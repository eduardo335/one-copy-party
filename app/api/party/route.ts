import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allocatePartySeats } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import type { PartySeatInput } from '@/lib/types';

const querySchema = z.object({
  game: z.string().trim().min(1).max(80).default('overcooked-2'),
  seats: z.coerce.number().int().min(2).max(6).default(4),
  owners: z.string().regex(/^[01]{1,6}$/).optional(),
  lowspec: z.enum(['0', '1']).default('0'),
  edition: z.string().regex(/^\d{4}-\d{2}-\d{2}-r\d+$/).optional(),
});

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    game: sp.get('game') ?? undefined,
    seats: sp.get('seats') ?? undefined,
    owners: sp.get('owners') ?? undefined,
    lowspec: sp.get('lowspec') ?? undefined,
    edition: sp.get('edition') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const loaded = await loadEditionBundle(parsed.data.edition ?? null);
  if (!loaded.ok) {
    const status =
      loaded.reason === 'EDITION_NOT_FOUND'
        ? 404
        : loaded.reason === 'INVALID_EDITION'
        ? 400
        : 503;
    return NextResponse.json(
      { error: loaded.message, reason: loaded.reason, latestEditionRev: loaded.latestEditionRev ?? null },
      { status }
    );
  }

  const { bundle } = loaded;
  const game = bundle.games.find((g) => g.key === parsed.data.game);
  if (!game) {
    return NextResponse.json({ error: `Unknown game key: ${parsed.data.game}` }, { status: 404 });
  }

  const ownerMask = parsed.data.owners ?? '1' + '0'.repeat(Math.max(0, parsed.data.seats - 1));
  const seats: PartySeatInput[] = Array.from({ length: parsed.data.seats }, (_, idx) => ({
    id: `seat-${idx + 1}`,
    name: idx === 0 ? '나' : `친구 ${idx + 1}`,
    ownsGame: ownerMask[idx] === '1',
    source: 'preset',
  }));

  const allocation = allocatePartySeats(game, seats, {
    lowSpecRequired: parsed.data.lowspec === '1',
  });

  return NextResponse.json({
    editionRev: bundle.editionRev,
    latestWeekStart: bundle.latestWeekStart,
    storageSource: loaded.source,
    attribution: '출처: GenRank.com',
    genrankQuestionUrl: bundle.primaryQuestionUrl,
    game: {
      key: game.key,
      displayNameKo: game.displayNameKo,
      displayNameEn: game.displayNameEn,
      maxPlayers: game.maxPlayers,
      inviteMode: game.inviteMode,
      priceKrw: game.steam.priceKrw,
      isFree: game.steam.isFree,
      discountPercent: game.steam.discountPercent,
      genrankUrl: game.genrankUrl,
      steamStoreUrl: game.steamStoreUrl,
    },
    allocation,
    omissionSummary: {
      weeksCount: bundle.omissionReport.weeksCount,
      freeInviteOmittedRate: bundle.omissionReport.freeInviteOption.omittedRate,
      twoPlayerOmittedRate: bundle.omissionReport.twoPlayerLimit.omittedRate,
    },
  });
}
