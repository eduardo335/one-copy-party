export type ParsedSteamIdentifier =
  | { kind: 'steamid64'; value: string }
  | { kind: 'vanity'; value: string };

export type SteamOwnedLookupResult =
  | {
      status: 'OK';
      source: 'steam-web-api' | 'public-xml';
      totalGamesCount: number;
      matchedAppIds: number[];
    }
  | { status: 'PRIVATE_PROFILE'; message: string }
  | { status: 'NOT_FOUND'; message: string }
  | { status: 'INVALID_INPUT'; message: string }
  | { status: 'RATE_LIMITED'; message: string }
  | { status: 'TIMEOUT'; message: string };

/**
 * Parses a 17-digit SteamID64, full Steam profile URL, or custom vanity URL/ID.
 */
export function parseSteamIdentifier(rawInput: string): ParsedSteamIdentifier | null {
  const input = rawInput.trim();
  if (!input || input.length > 200) return null;

  if (/^7656119\d{10}$/.test(input)) {
    return { kind: 'steamid64', value: input };
  }

  const profileMatch = input.match(
    /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(7656119\d{10})(?:\/.*|\?.*)?$/i
  );
  if (profileMatch?.[1]) {
    return { kind: 'steamid64', value: profileMatch[1] };
  }

  const vanityUrlMatch = input.match(
    /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/([A-Za-z0-9_-]{2,64})(?:\/.*|\?.*)?$/i
  );
  if (vanityUrlMatch?.[1]) {
    return { kind: 'vanity', value: vanityUrlMatch[1] };
  }

  if (/^[A-Za-z0-9_-]{2,64}$/.test(input)) {
    return { kind: 'vanity', value: input };
  }

  return null;
}

/**
 * Parses Steam Community public games XML (`?tab=all&xml=1`).
 */
export function parseSteamGamesXml(
  xml: string
):
  | { state: 'OK'; appIds: number[] }
  | { state: 'PRIVATE' }
  | { state: 'NOT_FOUND' } {
  const trimmed = xml.trim();
  if (!trimmed) return { state: 'NOT_FOUND' };

  if (/<error>.*could not be found.*<\/error>/i.test(trimmed)) {
    return { state: 'NOT_FOUND' };
  }
  if (
    /<privacyState>\s*(?:private|friendsonly)\s*<\/privacyState>/i.test(trimmed) ||
    /profile is private/i.test(trimmed)
  ) {
    return { state: 'PRIVATE' };
  }

  const appIds: number[] = [];
  const matches = trimmed.matchAll(/<appID>(\d+)<\/appID>/g);
  for (const m of matches) {
    const id = Number(m[1]);
    if (Number.isInteger(id) && id > 0) appIds.push(id);
  }

  if (appIds.length === 0 && !/<gamesList>/i.test(trimmed)) {
    return { state: 'NOT_FOUND' };
  }
  if (appIds.length === 0) {
    // Steam often returns an empty `<gamesList>` when game details privacy is non-public
    return { state: 'PRIVATE' };
  }

  return { state: 'OK', appIds };
}

export async function lookupSteamOwnedGames(
  rawIdentifier: string,
  catalogAppIds: number[],
  options: { apiKey?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<SteamOwnedLookupResult> {
  const parsed = parseSteamIdentifier(rawIdentifier);
  if (!parsed) {
    return {
      status: 'INVALID_INPUT',
      message: 'Steam 프로필 URL, 17자리 SteamID64, 또는 커스텀 ID를 입력해 주세요.',
    };
  }

  const catalogSet = new Set(catalogAppIds);
  const { apiKey = process.env.STEAM_WEB_API_KEY?.trim(), timeoutMs = 8000, fetchImpl = fetch } =
    options;

  async function fetchWithTimeout(url: string, headers: Record<string, string>) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // Preferred path: official Steam Web API when STEAM_WEB_API_KEY is configured
  if (apiKey) {
    try {
      let steamId64 = parsed.kind === 'steamid64' ? parsed.value : null;
      if (!steamId64) {
        const vanityRes = await fetchWithTimeout(
          `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(
            apiKey
          )}&vanityurl=${encodeURIComponent(parsed.value)}`,
          { Accept: 'application/json' }
        );
        if (vanityRes.status === 429) {
          return { status: 'RATE_LIMITED', message: 'Steam API 요청이 일시적으로 많습니다. 잠시 후 다시 시도하거나 수동으로 보유 체크해 주세요.' };
        }
        if (vanityRes.ok) {
          const data = (await vanityRes.json()) as { response?: { success?: number; steamid?: string } };
          if (data.response?.success === 1 && data.response.steamid) {
            steamId64 = data.response.steamid;
          } else {
            return { status: 'NOT_FOUND', message: '해당 Steam 프로필을 찾지 못했습니다. URL이나 ID를 다시 확인해 주세요.' };
          }
        }
      }

      if (steamId64) {
        const ownedRes = await fetchWithTimeout(
          `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(
            apiKey
          )}&steamid=${encodeURIComponent(steamId64)}&include_played_free_games=1`,
          { Accept: 'application/json' }
        );
        if (ownedRes.status === 429) {
          return { status: 'RATE_LIMITED', message: 'Steam API 요청이 많습니다. 수동으로 보유 게임을 선택해 주세요.' };
        }
        if (ownedRes.ok) {
          const data = (await ownedRes.json()) as {
            response?: { game_count?: number; games?: Array<{ appid: number }> };
          };
          const games = data.response?.games ?? [];
          if (!data.response || games.length === 0) {
            return {
              status: 'PRIVATE_PROFILE',
              message: '프로필 또는 게임 세부 정보가 비공개로 설정되어 있습니다. 아래 좌석에서 보유 여부를 직접 탭해 주세요.',
            };
          }
          const matchedAppIds = games
            .map((g) => g.appid)
            .filter((id) => catalogSet.has(id));
          return {
            status: 'OK',
            source: 'steam-web-api',
            totalGamesCount: data.response.game_count ?? games.length,
            matchedAppIds: Array.from(new Set(matchedAppIds)),
          };
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { status: 'TIMEOUT', message: 'Steam 응답이 지연되고 있습니다. 잠시 후 다시 시도하거나 수동으로 체크해 주세요.' };
      }
      // Fall through to public XML lookup
    }
  }

  // Fallback path: Steam Community public games XML (no API key needed)
  const xmlUrl =
    parsed.kind === 'steamid64'
      ? `https://steamcommunity.com/profiles/${encodeURIComponent(parsed.value)}/games?tab=all&xml=1`
      : `https://steamcommunity.com/id/${encodeURIComponent(parsed.value)}/games?tab=all&xml=1`;

  try {
    const res = await fetchWithTimeout(xmlUrl, {
      Accept: 'application/xml,text/xml;q=0.9,*/*;q=0.8',
      'User-Agent': 'OneCopyParty/1.0',
    });
    if (res.status === 429) {
      return {
        status: 'RATE_LIMITED',
        message: 'Steam 요청 한도에 걸렸습니다. 잠시 후 다시 시도하거나 좌석에서 보유 여부를 직접 체크해 주세요.',
      };
    }
    if (res.status === 404) {
      return {
        status: 'NOT_FOUND',
        message: '해당 Steam 프로필을 찾지 못했습니다. URL이나 ID를 확인해 주세요.',
      };
    }
    if (!res.ok) {
      return {
        status: 'PRIVATE_PROFILE',
        message: 'Steam 공개 게임 목록을 읽지 못했습니다(비공개 설정 가능). 좌석에서 직접 보유 체크해 주세요.',
      };
    }

    const xml = await res.text();
    const parsedXml = parseSteamGamesXml(xml);
    if (parsedXml.state === 'NOT_FOUND') {
      return {
        status: 'NOT_FOUND',
        message: '해당 Steam 프로필을 찾지 못했습니다. URL이나 ID를 확인해 주세요.',
      };
    }
    if (parsedXml.state === 'PRIVATE') {
      return {
        status: 'PRIVATE_PROFILE',
        message: '게임 세부 정보가 비공개이거나 공개 목록이 비어 있습니다. Steam 설정을 공개로 바꾸거나 좌석에서 직접 체크해 주세요.',
      };
    }

    const matchedAppIds = parsedXml.appIds.filter((id) => catalogSet.has(id));
    return {
      status: 'OK',
      source: 'public-xml',
      totalGamesCount: parsedXml.appIds.length,
      matchedAppIds: Array.from(new Set(matchedAppIds)),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        status: 'TIMEOUT',
        message: 'Steam 응답이 지연되고 있습니다. 좌석에서 보유 여부를 직접 체크해 주세요.',
      };
    }
    return {
      status: 'RATE_LIMITED',
      message: 'Steam 연결이 원활하지 않습니다. 좌석에서 보유 여부를 직접 체크해 주세요.',
    };
  }
}
