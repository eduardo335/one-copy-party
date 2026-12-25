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

export type LoadRoomResult =
  | { ok: true; room: LivePartyRoom; source: 'vercel-blob' | 'local-archive' }
  | {
      ok: false;
      reason: 'INVALID_CODE' | 'NOT_FOUND' | 'EXPIRED' | 'STORAGE_UNAVAILABLE';
      message: string;
    };

async function readRoomJson(code: string): Promise<LivePartyRoom | null> {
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
      return JSON.parse(text) as LivePartyRoom;
    } finally {
      clearTimeout(timer);
    }
  }

  const fullPath = path.join(process.cwd(), '.local-blob', relPath);
  try {
    const raw = await fs.readFile(fullPath, 'utf8');
    return JSON.parse(raw) as LivePartyRoom;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function writeRoomJson(room: LivePartyRoom): Promise<'vercel-blob' | 'local-archive'> {
  const useBlob = shouldUseVercelBlob();
  const relPath = getRoomBlobPath(room.code);
  const body = JSON.stringify(room, null, 2);

  if (useBlob) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), BLOB_TIMEOUT_MS);
    try {
      await put(relPath, body, {
        access: 'private',
        allowOverwrite: true,
        addRandomSuffix: false,
        contentType: 'application/json',
        cacheControlMaxAge: 0,
        abortSignal: controller.signal,
        ...getBlobTokenOption(),
      });
      return 'vercel-blob';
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
  const code = input.customCode && isValidRoomCode(input.customCode)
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
    editionRev: input.editionRev,
    gameKey: input.gameKey,
    partySize,
    lowSpecRequired: input.lowSpecRequired,
    createdAt: nowIso,
    expiresAt,
    updatedAt: nowIso,
    seats,
  };

  const source = await writeRoomJson(room);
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
    const room = await readRoomJson(clean);
    if (!room) {
      return {
        ok: false,
        reason: 'NOT_FOUND',
        message: '해당 파티 티켓을 찾을 수 없습니다.',
      };
    }
    const expiresMs = Date.parse(room.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) {
      return {
        ok: false,
        reason: 'EXPIRED',
        message: '이 파티 티켓은 유효 기간(24시간)이 지나 만료되었습니다.',
      };
    }
    return {
      ok: true,
      room,
      source: useBlob ? 'vercel-blob' : 'local-archive',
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

export async function updateLiveRoomSeat(
  code: string,
  patch: UpdateSeatPatch,
  now = new Date()
): Promise<LoadRoomResult> {
  const loaded = await loadLiveRoom(code, now);
  if (!loaded.ok) return loaded;

  const { room } = loaded;
  if (!Number.isInteger(patch.seatIndex) || patch.seatIndex < 0 || patch.seatIndex >= room.partySize) {
    return {
      ok: false,
      reason: 'INVALID_CODE',
      message: '선택한 좌석 번호가 유효하지 않습니다.',
    };
  }

  const nowIso = now.toISOString();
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

  const nextRoom: LivePartyRoom = {
    ...room,
    updatedAt: nowIso,
    seats: nextSeats,
  };

  try {
    const source = await writeRoomJson(nextRoom);
    return { ok: true, room: nextRoom, source };
  } catch {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '좌석 상태를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    };
  }
}
