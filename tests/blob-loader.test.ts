import { describe, expect, it } from 'vitest';
import { shouldUseVercelBlob } from '@/lib/storage/blob-loader';

describe('shouldUseVercelBlob', () => {
  it('returns false when env is empty or placeholder token is set', () => {
    expect(shouldUseVercelBlob({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      shouldUseVercelBlob({
        NODE_ENV: 'development',
        BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_...',
      } as NodeJS.ProcessEnv)
    ).toBe(false);
  });

  it('returns true with real BLOB_READ_WRITE_TOKEN', () => {
    expect(
      shouldUseVercelBlob({
        NODE_ENV: 'production',
        BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_abc123def456ghi789',
      } as NodeJS.ProcessEnv)
    ).toBe(true);
  });

  it('returns true on Vercel runtime with BLOB_STORE_ID even without static OIDC env var', () => {
    expect(
      shouldUseVercelBlob({
        NODE_ENV: 'production',
        VERCEL: '1',
        BLOB_STORE_ID: 'store_example123',
      } as NodeJS.ProcessEnv)
    ).toBe(true);
  });
});
