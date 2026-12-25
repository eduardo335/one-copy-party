import { cache } from 'react';
import fs from 'node:fs/promises';
import path from 'node:path';
import { get } from '@vercel/blob';
import type { LatestPointer, PartyEditionBundle } from '../types';

export const LATEST_POINTER_PATH = 'latest.json';
const BLOB_READ_TIMEOUT_MS = 8000;

export function getEditionBundlePath(editionRev: string): string {
  return `editions/${editionRev}/bundle.json`;
}

export function isValidEditionRev(rev: string): boolean {
  return /^\d{4}-\d{2}-\d{2}-r\d+$/.test(rev);
}

export type LoadEditionResult =
  | {
      ok: true;
      bundle: PartyEditionBundle;
      source: 'vercel-blob' | 'local-archive';
      isLatest: boolean;
    }
  | {
      ok: false;
      reason: 'INVALID_EDITION' | 'EDITION_NOT_FOUND' | 'STORAGE_UNAVAILABLE';
      message: string;
      latestEditionRev?: string;
    };

function isRealBlobToken(token: string | undefined): boolean {
  if (!token) return false;
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (trimmed.includes('...')) return false;
  return trimmed.startsWith('vercel_blob_rw_') || trimmed.length >= 30;
}

export function shouldUseVercelBlob(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isRealBlobToken(env.BLOB_READ_WRITE_TOKEN)) return true;
  const hasStoreId = Boolean(env.BLOB_STORE_ID?.trim());
  const isVercelRuntime =
    env.VERCEL === '1' || env.VERCEL === 'true' || Boolean(env.VERCEL_OIDC_TOKEN?.trim());
  return hasStoreId && isVercelRuntime;
}

function allowLocalFallback(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' || env.ALLOW_LOCAL_BLOB_FALLBACK === 'true';
}

function getBlobTokenOption(): { token?: string } {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  return isRealBlobToken(token) ? { token } : {};
}

async function readBlobJson<T>(pathname: string, useCache: boolean): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BLOB_READ_TIMEOUT_MS);
  try {
    const res = await get(pathname, {
      access: 'private',
      useCache,
      abortSignal: controller.signal,
      ...getBlobTokenOption(),
    });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    const text = await new Response(res.stream).text();
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function readLocalJson<T>(relativePath: string): Promise<T | null> {
  const fullPath = path.join(process.cwd(), '.local-blob', relativePath);
  try {
    const text = await fs.readFile(fullPath, 'utf8');
    return JSON.parse(text) as T;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function loadEditionBundleInternal(
  requestedEdition?: string | null
): Promise<LoadEditionResult> {
  const cleanRequested = requestedEdition?.trim() || null;
  if (cleanRequested && !isValidEditionRev(cleanRequested)) {
    return {
      ok: false,
      reason: 'INVALID_EDITION',
      message: '요청한 에디션 형식이 올바르지 않습니다.',
    };
  }

  const useBlob = shouldUseVercelBlob();
  const source: 'vercel-blob' | 'local-archive' = useBlob ? 'vercel-blob' : 'local-archive';

  if (!useBlob && !allowLocalFallback()) {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '데이터 저장소 연결이 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.',
    };
  }

  try {
    if (cleanRequested) {
      const bundle = useBlob
        ? await readBlobJson<PartyEditionBundle>(getEditionBundlePath(cleanRequested), true)
        : await readLocalJson<PartyEditionBundle>(getEditionBundlePath(cleanRequested));

      if (!bundle) {
        const latestPointer = useBlob
          ? await readBlobJson<LatestPointer>(LATEST_POINTER_PATH, false)
          : await readLocalJson<LatestPointer>(LATEST_POINTER_PATH);
        return {
          ok: false,
          reason: 'EDITION_NOT_FOUND',
          message: '요청한 보관 에디션을 찾을 수 없습니다.',
          latestEditionRev: latestPointer?.editionRev,
        };
      }

      return {
        ok: true,
        bundle,
        source,
        isLatest: false,
      };
    }

    const pointer = useBlob
      ? await readBlobJson<LatestPointer>(LATEST_POINTER_PATH, false)
      : await readLocalJson<LatestPointer>(LATEST_POINTER_PATH);

    if (!pointer?.editionRev || !isValidEditionRev(pointer.editionRev)) {
      return {
        ok: false,
        reason: 'STORAGE_UNAVAILABLE',
        message: '아직 발행된 주간 측정 데이터가 없습니다.',
      };
    }

    const bundle = useBlob
      ? await readBlobJson<PartyEditionBundle>(getEditionBundlePath(pointer.editionRev), true)
      : await readLocalJson<PartyEditionBundle>(getEditionBundlePath(pointer.editionRev));

    if (!bundle) {
      return {
        ok: false,
        reason: 'STORAGE_UNAVAILABLE',
        message: '최신 측정 묶음을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      };
    }

    return {
      ok: true,
      bundle,
      source,
      isLatest: true,
    };
  } catch {
    return {
      ok: false,
      reason: 'STORAGE_UNAVAILABLE',
      message: '데이터 저장소 응답이 지연되었거나 일시적으로 연결할 수 없습니다.',
    };
  }
}

export const loadEditionBundle = cache(loadEditionBundleInternal);
