import fs from 'node:fs/promises';
import path from 'node:path';
import { GenRankApiError } from '../genrank/client';
import type { LatestPointer } from '../types';

export const ALLOWED_GENRANK_ERROR_CODES = new Set<string>([
  'RATE_LIMITED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'BAD_REQUEST',
  'TIMEOUT',
  'NETWORK_ERROR',
  'API_ERROR',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
]);

function redactSecrets(message: string): string {
  return message
    .replace(/grk_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
    .replace(/vercel_blob_rw_[A-Za-z0-9_-]+/g, '[REDACTED_TOKEN]');
}

export function sanitizeCliErrorLabel(err: unknown): string {
  if (err instanceof GenRankApiError) {
    const safeCode =
      ALLOWED_GENRANK_ERROR_CODES.has(err.code) || /^HTTP_[45]\d{2}$/.test(err.code)
        ? err.code
        : 'UPSTREAM_ERROR';
    return `HTTP ${err.status} (${safeCode})`;
  }
  if (err instanceof Error) {
    return redactSecrets(err.message);
  }
  return 'Unexpected error';
}

export function compareEditionRevs(a: string, b: string): number {
  const ma = a.match(/^(\d{4}-\d{2}-\d{2})-r(\d+)$/);
  const mb = b.match(/^(\d{4}-\d{2}-\d{2})-r(\d+)$/);
  if (!ma || !mb) return a.localeCompare(b);
  if (ma[1] !== mb[1]) return ma[1]!.localeCompare(mb[1]!);
  return Number(ma[2]) - Number(mb[2]);
}

export async function writeFileAtomicReplace(targetPath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tempPath = `${targetPath}.tmp-${suffix}`;
  let renamed = false;
  try {
    await fs.writeFile(tempPath, content, 'utf8');
    await fs.rename(tempPath, targetPath);
    renamed = true;
  } finally {
    if (!renamed) {
      await fs.rm(tempPath, { force: true }).catch(() => {});
    }
  }
}

function isValidPointerShape(value: unknown): value is LatestPointer {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.editionRev === 'string' &&
    p.editionRev.length > 0 &&
    typeof p.categoryKey === 'string' &&
    p.categoryKey.length > 0 &&
    typeof p.publishedAt === 'string' &&
    p.publishedAt.length > 0 &&
    typeof p.latestWeekStart === 'string' &&
    p.latestWeekStart.length > 0
  );
}

export async function readLocalPointerSafe(
  pointerPath: string
): Promise<{ pointer: LatestPointer | null; corrupted: boolean }> {
  let raw: string;
  try {
    raw = await fs.readFile(pointerPath, 'utf8');
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return { pointer: null, corrupted: false };
    }
    throw err;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidPointerShape(parsed)) {
      return { pointer: null, corrupted: true };
    }
    return { pointer: parsed, corrupted: false };
  } catch (err) {
    if (err instanceof SyntaxError) {
      return { pointer: null, corrupted: true };
    }
    throw err;
  }
}
