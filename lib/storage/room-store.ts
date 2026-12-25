import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { get, put } from '@vercel/blob';
import { shouldUseVercelBlob } from './blob-loader';
import { writeFileAtomicReplace } from './refresh-helpers';
import type { LivePadStatus, LivePartyRoom, LiveRoomSeat } from '../types';

export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const BLOB_TIMEOUT_MS = 8000;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const MAX_UPDATE_RETRIES = 4;
const LOCK_STALE_MS = 5000;

class RoomConflictError extends Error {
  constructor(message = 'Room ETag conflict') {
    super(message);
    this.name = 'RoomConflictError';
  }
}

function isRealBlobToken(token: string | undefined): boolean {
  if (!token) return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.includes('...')) return false;
  return trimmed.startsWith('vercel_blob_rw_') || trimmed.length >= 30;
}

function getBlobTokenOption(): { token?: string } {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  return isRealBlobToken(token) ? { token } : {};
}

function allowLocalFallback(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' || env.ALLOW_LOCAL_BLOB_FALLBACK === 'true';
}

function isBlobPreconditionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { statusCode?: number; status?: number; name?: string; message?: string };
  if (rec.statusCode === 412 || rec.status === 412) return true;
  if (rec.statusCode === 409 || rec.status === 409) return true;
  const text = `${rec.name ?? ''} ${rec.message ?? ''}`.toLowerCase();
  return (
    text.includes('precondition') ||
    text.includes('etag') ||
    text.includes('ifmatch') ||
    text.includes('if-match') ||
    text.includes('conflict') ||
    text.includes('already exists') ||
    text.includes('modified')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function isValidRoomCode(code: string): boolean {
  return /^[a-z0-9]{6,10}$/.test(code);
}

export function generateRoomCode(length = 7): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return out;
}

export function getRoomBlobPath(code: string): string {
  return `rooms/${code}.json`;
}

export type RoomFailureReason =
  | 'INVALID_CODE'
  | 'NOT_FOUND'
  | 'EXPIRED'
  | 'CONFLICT'
  | 'STORAGE_UNAVAILABLE';

export type LoadRoomResult =
  | { ok: true; room: LivePartyRoom; source: 'vercel-blob' | 'local-archive'; etag?: string }
  | { ok: false; reason: RoomFailureReason; message: string };

async function withLocalRoomLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
  const fullPath = path.join(process.cwd(), '.local-blob', getRoomBlobPath(code));
  const lockPath = `${fullPath}.lock`;
  await fs.mkdir(path.dirname(fullPath), { recursive: true });

  let handle: fs.FileHandle | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      handle = await fs.open(lockPath, 'wx');
      break;
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
        try {
          const stat = await fs.stat(lockPath);
          if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
            await fs.rm(lockPath, { force: true }).catch(() => {});
            continue;
          }
        } catch {
          // Lock removed between open and stat; retry immediately
          continue;
        }
        await sleep(15 + Math.floor(Math.random() * 15));
        continue;
      }
      throw err;
    }
  }

  if (!handle) {
    throw new RoomConflictError('Local room lock timeout');
  }

  try {
    return await fn();
  } finally {
    await handle.close().catch(() => {});
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}

function normalizeStrongEtag(etag: string | undefined): string | undefined {
  if (!etag) return undefined;
  return etag.trim().replace(/^W\//i, '');
}

async function readRoomWithEtag(
  code: string
): Promise<{ room: LivePartyRoom; etag?: string; source: 'vercel-blob' | 'local-archive' } | null> {
  const useBlob = shouldUseVercelBlob();
  const relPath = getRoomBlobPath(code);

  if (useBlob) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BLOB_TIMEOUT_MS);
    try {
      const res = await get(relPath, {
        access: 'private',
        useCache: false,
        abortSignal: controller.signal,
        ...getBlobTokenOption(),
      });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const text = await new Response(res.stream).text();
      return {
        room: JSON.parse(text) as LivePartyRoom,
        etag: normalizeStrongEtag(res.blob.etag),
        source: 'vercel-blob',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const fullPath = path.join(process.cwd(), '.local-blob', relPath);
  try {
    const raw = await fs.readFile(fullPath, 'utf8');
    const parsed = JSON.parse(raw) as LivePartyRoom;
    return {
      room: parsed,
      etag: `v${parsed.version ?? 0}:${parsed.updatedAt}`,
      source: 'local-archive',
    };
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function writeRoomJson(
  room: LivePartyRoom,
  options: { ifMatch?: string; allowCreate?: boolean } = {}
): Promise<'vercel-blob' | 'local-archive'> {
  const useBlob = shouldUseVercelBlob();
  const relPath = getRoomBlobPath(room.code);
  const body = JSON.stringify(room, null, 2);

  if (useBlob) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BLOB_TIMEOUT_MS);
    try {
      await put(relPath, body, {
        access: 'private',
        allowOverwrite: Boolean(options.ifMatch) || !options.allowCreate,
        ...(options.ifMatch ? { ifMatch: options.ifMatch } : {}),
        addRandomSuffix: false,
        contentType: 'application/json',
        cacheControlMaxAge: 0,
        abortSignal: controller.signal,
        ...getBlobTokenOption(),
      });
      return 'vercel-blob';
    } catch (err) {
      if (options.ifMatch && isBlobPreconditionError(err)) {
        throw new RoomConflictError();
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  if (!allowLocalFallback()) {
    throw new Error('Room storage unavailable');
  }

  const fullPath = path.join(process.cwd(), '.local-blob', relPath);
  await writeFileAtomicReplace(fullPath, body);
  return 'local-archive';
}

export interface CreateLiveRoomInput {
  editionRev: string;
  gameKey: string;
  partySize: number;
  lowSpecRequired: boolean;
  hostNickname?: string;
  hostOwnsGame?: boolean;
  hostPadStatus?: LivePadStatus;
  hostDetectedPadCount?: number;
  customCode?: string;
  now?: Date;
}

export async function createLiveRoom(
  input: CreateLiveRoomInput
): Promise<{ room: LivePartyRoom; source: 'vercel-blob' | 'local-archive' }> {
  const nowDate = input.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + ROOM_TTL_MS).toISOString();
  const partySize = Math.max(2, Math.min(6, input.partySize));
  const code =
    input.customCode && isValidRoomCode(input.customCode)
      ? input.customCode
      : generateRoomCode();

  const seats: LiveRoomSeat[] = Array.from({ length: partySize }, (_, idx) => {
    if (idx === 0) {
      return {
        seatIndex: 0,
        nickname: input.hostNickname?.trim().slice(0, 20) || '나',
        joined: true,
        ownsGame: Boolean(input.hostOwnsGame),
        padStatus: input.hostPadStatus ?? 'unknown',
        detectedPadCount: Math.max(0, Math.min(4, input.hostDetectedPadCount ?? 0)),
        updatedAt: nowIso,
      };
    }
    return {
      seatIndex: idx,
      nickname: `친구 ${idx + 1}`,
      joined: false,
      ownsGame: false,
      padStatus: 'unknown',
      detectedPadCount: 0,
      updatedAt: nowIso,
    };
  });

  const room: LivePartyRoom = {
    code,
    version: 1,
    editionRev: input.editionRev,
    gameKey: input.gameKey,
    partySize,
    lowSpecRequired: input.lowSpecRequired,
    createdAt: nowIso,
    expiresAt,
    updatedAt: nowIso,
    seats,
  };

  const source = await writeRoomJson(room, { allowCreate: true });
  return { room, source };
}

export async function loadLiveRoom(code: string, now = new Date()): Promise<LoadRoomResult> {
  const clean = code.trim().toLowerCase();
  if (!isValidRoomCode(clean)) {
    return {
      ok: false,
      reason: 'INVALID_CODE',
      message: '올바르지 않은 파티 티켓 코드입니다.',
    };
  }

  const useBlob = shouldUseVercelBlob();
  if (!useBlob && !allowLocalFallback()) {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '실시간 티켓 저장소 연결이 준비되지 않았습니다.',
    };
  }

  try {
    const found = await readRoomWithEtag(clean);
    if (!found) {
      return {
        ok: false,
        reason: 'NOT_FOUND',
        message: '해당 파티 티켓을 찾을 수 없습니다.',
      };
    }
    const expiresMs = Date.parse(found.room.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) {
      return {
        ok: false,
        reason: 'EXPIRED',
        message: '이 파티 티켓은 유효 기간(24시간)이 지나 만료되었습니다.',
      };
    }
    return {
      ok: true,
      room: found.room,
      source: found.source,
      etag: found.etag,
    };
  } catch {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '파티 티켓을 불러오는 중 일시적인 오류가 발생했습니다.',
    };
  }
}

export interface UpdateSeatPatch {
  seatIndex: number;
  nickname?: string;
  joined: boolean;
  ownsGame: boolean;
  padStatus: LivePadStatus;
  detectedPadCount?: number;
}

function applySeatPatch(room: LivePartyRoom, patch: UpdateSeatPatch, nowIso: string): LivePartyRoom {
  const nextSeats = room.seats.map((seat) => {
    if (seat.seatIndex !== patch.seatIndex) return seat;
    return {
      ...seat,
      nickname: patch.nickname?.trim().slice(0, 20) || seat.nickname,
      joined: patch.joined,
      ownsGame: patch.ownsGame,
      padStatus: patch.padStatus,
      detectedPadCount: Math.max(0, Math.min(4, patch.detectedPadCount ?? seat.detectedPadCount)),
      updatedAt: nowIso,
    };
  });
  return {
    ...room,
    version: (room.version ?? 0) + 1,
    updatedAt: nowIso,
    seats: nextSeats,
  };
}

/**
 * Updates a single seat safely under concurrent check-ins:
 * - Vercel Private Blob: conditional write using `ifMatch: etag`, retrying by
 *   re-reading the latest room and re-applying only the target seat patch.
 * - Local archive fallback: exclusive `.lock` file serialization.
 */
export async function updateLiveRoomSeat(
  code: string,
  patch: UpdateSeatPatch,
  now = new Date()
): Promise<LoadRoomResult> {
  const clean = code.trim().toLowerCase();
  if (!isValidRoomCode(clean)) {
    return {
      ok: false,
      reason: 'INVALID_CODE',
      message: '올바르지 않은 파티 티켓 코드입니다.',
    };
  }

  const useBlob = shouldUseVercelBlob();
  if (!useBlob && !allowLocalFallback()) {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '실시간 티켓 저장소 연결이 준비되지 않았습니다.',
    };
  }

  if (!useBlob) {
    try {
      return await withLocalRoomLock(clean, async () => {
        const loaded = await loadLiveRoom(clean, now);
        if (!loaded.ok) return loaded;
        if (
          !Number.isInteger(patch.seatIndex) ||
          patch.seatIndex < 0 ||
          patch.seatIndex >= loaded.room.partySize
        ) {
          return {
            ok: false,
            reason: 'INVALID_CODE',
            message: '선택한 좌석 번호가 유효하지 않습니다.',
          };
        }
        const nextRoom = applySeatPatch(loaded.room, patch, now.toISOString());
        const source = await writeRoomJson(nextRoom);
        return { ok: true, room: nextRoom, source };
      });
    } catch (err) {
      if (err instanceof RoomConflictError) {
        return {
          ok: false,
          reason: 'CONFLICT',
          message: '다른 친구와 동시에 저장되어 충돌했습니다. 최신 상태를 확인한 뒤 다시 눌러 주세요.',
        };
      }
      return {
        ok: false,
        reason: 'STORAGE_UNAVAILABLE',
        message: '좌석 상태를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      };
    }
  }

  for (let attempt = 0; attempt < MAX_UPDATE_RETRIES; attempt++) {
    const loaded = await loadLiveRoom(clean, now);
    if (!loaded.ok) return loaded;
    if (
      !Number.isInteger(patch.seatIndex) ||
      patch.seatIndex < 0 ||
      patch.seatIndex >= loaded.room.partySize
    ) {
      return {
        ok: false,
        reason: 'INVALID_CODE',
        message: '선택한 좌석 번호가 유효하지 않습니다.',
      };
    }

    const nextRoom = applySeatPatch(loaded.room, patch, now.toISOString());
    try {
      const source = await writeRoomJson(nextRoom, {
        ifMatch: loaded.etag,
        allowCreate: false,
      });
      return { ok: true, room: nextRoom, source };
    } catch (err) {
      if (err instanceof RoomConflictError && attempt < MAX_UPDATE_RETRIES - 1) {
        await sleep(30 * (attempt + 1) + Math.floor(Math.random() * 25));
        continue;
      }
      if (err instanceof RoomConflictError) {
        return {
          ok: false,
          reason: 'CONFLICT',
          message: '다른 친구와 동시에 저장되어 충돌했습니다. 최신 상태를 확인한 뒤 다시 눌러 주세요.',
        };
      }
      return {
        ok: false,
        reason: 'STORAGE_UNAVAILABLE',
        message: '좌석 상태를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      };
    }
  }

  return {
    ok: false,
    reason: 'CONFLICT',
    message: '다른 친구와 동시에 저장되어 충돌했습니다. 최신 상태를 확인한 뒤 다시 눌러 주세요.',
  };
}
