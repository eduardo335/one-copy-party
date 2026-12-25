import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { STEAM_GAME_CATALOG } from '@/lib/catalog/steam-mapping';
import { lookupSteamOwnedGames } from '@/lib/steam/owned-client';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

const querySchema = z.object({
  id: z.string().trim().min(2).max(200),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    id: request.nextUrl.searchParams.get('id') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      {
        status: 'INVALID_INPUT',
        message: 'Steam 프로필 URL, 17자리 SteamID64, 또는 커스텀 ID를 입력해 주세요.',
      },
      { status: 400 }
    );
  }

  const loaded = await loadEditionBundle();
  const catalogAppIds = loaded.ok
    ? loaded.bundle.games.map((g) => g.steamAppId)
    : STEAM_GAME_CATALOG.map((g) => g.steamAppId);

  const result = await lookupSteamOwnedGames(parsed.data.id, catalogAppIds);

  if (result.status === 'OK') {
    const matchedKeys = (loaded.ok ? loaded.bundle.games : STEAM_GAME_CATALOG)
      .filter((g) => result.matchedAppIds.includes(g.steamAppId))
      .map((g) => g.key);
    return NextResponse.json(
      {
        status: 'OK',
        source: result.source,
        totalGamesCount: result.totalGamesCount,
        matchedAppIds: result.matchedAppIds,
        matchedGameKeys: matchedKeys,
      },
      { status: 200 }
    );
  }

  const statusMap = {
    INVALID_INPUT: 400,
    NOT_FOUND: 404,
    PRIVATE_PROFILE: 200,
    RATE_LIMITED: 429,
    TIMEOUT: 504,
  } as const;

  return NextResponse.json(result, { status: statusMap[result.status] });
}
