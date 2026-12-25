import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GenRankApiError } from '@/lib/genrank/client';
import {
  compareEditionRevs,
  readLocalPointerSafe,
  sanitizeCliErrorLabel,
  writeFileAtomicReplace,
} from '@/lib/storage/refresh-helpers';

describe('refresh-helpers', () => {
  it('compares edition revisions numerically', () => {
    expect(compareEditionRevs('2026-12-20-r2', '2026-12-20-r10')).toBeLessThan(0);
    expect(compareEditionRevs('2026-12-20-r1', '2026-12-13-r9')).toBeGreaterThan(0);
  });

  it('masks arbitrary upstream error codes and secret-like tokens', () => {
    expect(sanitizeCliErrorLabel(new GenRankApiError('limited', 429, 'RATE_LIMITED'))).toBe(
      'HTTP 429 (RATE_LIMITED)'
    );
    expect(sanitizeCliErrorLabel(new GenRankApiError('boom', 500, 'SECRET_grk_123'))).toBe(
      'HTTP 500 (UPSTREAM_ERROR)'
    );
    expect(sanitizeCliErrorLabel(new Error('bad grk_abc123 and vercel_blob_rw_tok'))).toBe(
      'bad [REDACTED_KEY] and [REDACTED_TOKEN]'
    );
  });

  it('atomically replaces latest.json and recovers from truncated JSON', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ocp-ptr-'));
    try {
      const p = path.join(dir, 'latest.json');
      expect(await readLocalPointerSafe(p)).toEqual({ pointer: null, corrupted: false });
      await fs.writeFile(p, '{"editionRev":', 'utf8');
      expect(await readLocalPointerSafe(p)).toEqual({ pointer: null, corrupted: true });
      const payload = {
        editionRev: '2026-12-20-r1',
        categoryKey: 'content-gaming-pc',
        publishedAt: '2026-12-25T00:00:00.000Z',
        latestWeekStart: '2026-12-20',
      };
      await writeFileAtomicReplace(p, JSON.stringify(payload, null, 2));
      expect(await readLocalPointerSafe(p)).toEqual({ pointer: payload, corrupted: false });
      expect(await fs.readdir(dir)).toEqual(['latest.json']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
