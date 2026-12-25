import type {
  GenRankMatrixResponse,
  GenRankQuestionResultsResponse,
  GenRankRunsResponse,
} from '../types';

export const GENRANK_BASE_URL = 'https://www.genrank.com/api/v2';

export interface GenRankFetchResult<T> {
  data: T;
  status: number;
  isStale: boolean;
  staleAt: string | null;
  retryAfterSeconds: number | null;
  quota: {
    rateLimitRemaining: string | null;
    dayRemaining: string | null;
    monthRemaining: string | null;
  };
}

export class GenRankApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds: number | null;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'GenRankApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface GenRankClientOptions {
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function parseRetryAfter(headerValue: string | null, body: unknown): number | null {
  if (headerValue) {
    const secs = Number(headerValue.trim());
    if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
  }
  if (
    body &&
    typeof body === 'object' &&
    'retry_after_seconds' in body &&
    typeof (body as { retry_after_seconds?: unknown }).retry_after_seconds === 'number'
  ) {
    return Math.ceil((body as { retry_after_seconds: number }).retry_after_seconds);
  }
  return null;
}

export function createGenRankClient(options: GenRankClientOptions) {
  const { apiKey, timeoutMs = 10000, fetchImpl = fetch } = options;

  if (!apiKey || !apiKey.trim()) {
    throw new Error('GENRANK_API_KEY is required on server/CLI only.');
  }

  async function request<T>(routePath: string): Promise<GenRankFetchResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchImpl(`${GENRANK_BASE_URL}${routePath}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }

      const staleHeader = res.headers.get('x-genrank-stale');
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'), parsed);

      if (!res.ok) {
        const errBody =
          parsed && typeof parsed === 'object' ? (parsed as { error?: string; code?: string }) : {};
        throw new GenRankApiError(
          errBody.error || `GenRank API error (HTTP ${res.status})`,
          res.status,
          errBody.code || `HTTP_${res.status}`,
          retryAfter
        );
      }

      return {
        data: parsed as T,
        status: res.status,
        isStale: Boolean(staleHeader),
        staleAt: staleHeader,
        retryAfterSeconds: retryAfter,
        quota: {
          rateLimitRemaining: res.headers.get('x-ratelimit-remaining'),
          dayRemaining: res.headers.get('x-quota-remaining'),
          monthRemaining: res.headers.get('x-quota-month-remaining'),
        },
      };
    } catch (err) {
      if (err instanceof GenRankApiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new GenRankApiError(`GenRank API timeout after ${timeoutMs}ms`, 504, 'TIMEOUT');
      }
      throw new GenRankApiError(
        err instanceof Error ? err.message : 'Network error calling GenRank API',
        503,
        'NETWORK_ERROR'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getRuns(weeks = 8) {
      return request<GenRankRunsResponse>(
        `/runs?language=ko&scope=national&weeks=${encodeURIComponent(String(weeks))}`
      );
    },
    getCategoryMatrix(categoryKey: string, limit = 30) {
      const params = new URLSearchParams({
        language: 'ko',
        limit: String(limit),
      });
      return request<GenRankMatrixResponse>(
        `/categories/${encodeURIComponent(categoryKey)}/matrix?${params.toString()}`
      );
    },
    getQuestionResults(slug: string, week?: string) {
      const params = new URLSearchParams({ language: 'ko' });
      if (week) params.set('week', week);
      return request<GenRankQuestionResultsResponse>(
        `/questions/${encodeURIComponent(slug)}/results?${params.toString()}`
      );
    },
  };
}
