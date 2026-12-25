import type { SteamStoreSnapshot } from '../types';

export interface SteamAppDetailsPayload {
  [appId: string]: {
    success?: boolean;
    data?: {
      steam_appid?: number;
      name?: string;
      is_free?: boolean;
      header_image?: string;
      controller_support?: string;
      price_overview?: {
        currency?: string;
        initial?: number;
        final?: number;
        discount_percent?: number;
      };
      categories?: Array<{
        id: number;
        description?: string;
      }>;
    };
  };
}

/**
 * Parses a live Steam Store `appdetails` response (`cc=kr&l=korean`, without `filters=`).
 * Note: Steam KRW `price_overview.final` is denominated in hundredths of a won (e.g., 880000 -> 8800).
 */
export function parseSteamStorePayload(
  appId: number,
  payload: SteamAppDetailsPayload,
  fetchedAt = new Date().toISOString()
): SteamStoreSnapshot | null {
  const entry = payload[String(appId)];
  if (!entry || !entry.success || !entry.data) {
    return null;
  }

  const d = entry.data;
  const isFree = Boolean(d.is_free);
  const finalRaw = d.price_overview?.final;
  const initialRaw = d.price_overview?.initial;
  const priceKrw = isFree
    ? 0
    : typeof finalRaw === 'number' && Number.isFinite(finalRaw) && finalRaw >= 0
    ? Math.round(finalRaw / 100)
    : 0;
  const initialPriceKrw = isFree
    ? 0
    : typeof initialRaw === 'number' && Number.isFinite(initialRaw) && initialRaw >= 0
    ? Math.round(initialRaw / 100)
    : priceKrw;
  const discountPercent =
    !isFree && typeof d.price_overview?.discount_percent === 'number'
      ? Math.max(0, Math.min(100, Math.round(d.price_overview.discount_percent)))
      : 0;

  const categoryIds = new Set((d.categories ?? []).map((c) => c.id));
  const ctrl = (d.controller_support ?? '').toLowerCase();
  const steamControllerSupport: SteamStoreSnapshot['steamControllerSupport'] =
    ctrl === 'full' || categoryIds.has(28)
      ? 'FULL'
      : ctrl === 'partial' || categoryIds.has(18)
      ? 'PARTIAL'
      : 'NONE';

  return {
    appId,
    name: d.name ?? `App ${appId}`,
    isFree,
    priceKrw,
    initialPriceKrw,
    discountPercent,
    headerImageUrl:
      typeof d.header_image === 'string' && d.header_image.startsWith('https://')
        ? d.header_image
        : `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
    steamHasRemotePlay: categoryIds.has(44),
    steamHasOnlineCoop: categoryIds.has(38),
    steamHasSharedSplitCoop: categoryIds.has(39) || categoryIds.has(24),
    steamControllerSupport,
    fetchedAt,
  };
}

export async function fetchSteamStoreSnapshot(
  appId: number,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<SteamStoreSnapshot | null> {
  const { timeoutMs = 10000, fetchImpl = fetch } = options;
  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(
    String(appId)
  )}&cc=kr&l=korean`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'OneCopyParty/1.0',
        },
        signal: controller.signal,
      });

      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      if (!res.ok) return null;

      const json = (await res.json()) as SteamAppDetailsPayload;
      return parseSteamStorePayload(appId, json);
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
