import { allocatePartySeats } from './seat-allocator';
import type {
  EnrichedGameRecord,
  GameOverpaymentRow,
  OmissionReport8w,
  OneCopyDeal,
  OverpaymentReport8w,
  PartySeatInput,
  PartySizeCoverageRow,
} from '../types';

/**
 * Computes hypothetical per-party price differences between buying separate
 * copies vs using Friend's Pass / Remote Play Together for games where free
 * invite wording was not detected. Intended strictly as contextual reference
 * on /analysis (never presented as real consumer loss).
 */
export function computeOverpaymentReport(
  games: EnrichedGameRecord[],
  omissionReport: OmissionReport8w
): OverpaymentReport8w {
  const gameByKey = new Map(games.map((g) => [g.key, g]));

  const byGame: GameOverpaymentRow[] = [];
  let totalOmittedMentions = 0;
  let cumulativeOverpayKrw = 0;

  for (const stat of omissionReport.freeInviteOption.byGame) {
    const game = gameByKey.get(stat.gameKey);
    if (!game || game.steam.isFree || game.steam.priceKrw <= 0) continue;
    const targetPlayers = Math.max(2, game.maxRemotePlayPlayers ?? game.maxPlayers);
    const extraCopiesPerParty = Math.max(1, targetPlayers - 1);
    const overpayPerPartyKrw = extraCopiesPerParty * game.steam.priceKrw;
    const rowCumulative = stat.omitted * overpayPerPartyKrw;
    const perPersonOneCopyKrw = Math.ceil(game.steam.priceKrw / targetPlayers);

    totalOmittedMentions += stat.omitted;
    cumulativeOverpayKrw += rowCumulative;

    byGame.push({
      gameKey: game.key,
      gameNameKo: game.displayNameKo,
      inviteMode: game.inviteMode,
      targetPlayers,
      priceKrw: game.steam.priceKrw,
      discountPercent: game.steam.discountPercent,
      omittedMentions: stat.omitted,
      totalMentions: stat.mentions,
      extraCopiesPerParty,
      overpayPerPartyKrw,
      cumulativeOverpayKrw: rowCumulative,
      perPersonOneCopyKrw,
      genrankUrl: game.genrankUrl,
    });
  }

  byGame.sort(
    (a, b) =>
      b.overpayPerPartyKrw - a.overpayPerPartyKrw ||
      b.omittedMentions - a.omittedMentions
  );

  const averageOverpayPerOmissionKrw =
    totalOmittedMentions > 0 ? Math.round(cumulativeOverpayKrw / totalOmittedMentions) : 0;

  const cheapestOneCopyDeals: OneCopyDeal[] = games
    .filter(
      (g) =>
        !g.steam.isFree &&
        g.steam.priceKrw > 0 &&
        (g.inviteMode === 'FRIENDS_PASS' ||
          g.inviteMode === 'REMOTE_PLAY_TOGETHER' ||
          g.inviteMode === 'GIFT_COPY_BUNDLE')
    )
    .map((g) => {
      const targetPlayers =
        g.inviteMode === 'GIFT_COPY_BUNDLE'
          ? 2
          : Math.max(2, g.maxRemotePlayPlayers ?? g.maxPlayers);
      return {
        gameKey: g.key,
        gameNameKo: g.displayNameKo,
        inviteMode: g.inviteMode,
        priceKrw: g.steam.priceKrw,
        discountPercent: g.steam.discountPercent,
        targetPlayers,
        perPersonKrw: Math.ceil(g.steam.priceKrw / targetPlayers),
        genrankUrl: g.genrankUrl,
      };
    })
    .sort((a, b) => a.perPersonKrw - b.perPersonKrw || b.discountPercent - a.discountPercent);

  return {
    totalOmittedMentions,
    averageOverpayPerOmissionKrw,
    cumulativeOverpayKrw,
    byGame,
    cheapestOneCopyDeals,
  };
}

/**
 * Returns paid one-copy (or 1+1) deals that genuinely allow EVERY member of
 * `partySize` to play together on a single purchase.
 */
export function filterDealsForPartySize(
  games: EnrichedGameRecord[],
  partySize: number
): OneCopyDeal[] {
  const unownedSeats: PartySeatInput[] = Array.from({ length: partySize }, (_, i) => ({
    id: `seat-${i + 1}`,
    name: i === 0 ? '나' : `친구 ${i + 1}`,
    ownsGame: false,
    source: 'preset',
  }));

  return games
    .filter((g) => !g.steam.isFree && g.steam.priceKrw > 0)
    .map((g) => ({ game: g, alloc: allocatePartySeats(g, unownedSeats) }))
    .filter(({ alloc }) => alloc.canEveryonePlay && alloc.copiesToBuy === 1)
    .map(({ game, alloc }) => ({
      gameKey: game.key,
      gameNameKo: game.displayNameKo,
      inviteMode: game.inviteMode,
      priceKrw: game.steam.priceKrw,
      discountPercent: game.steam.discountPercent,
      targetPlayers: partySize,
      perPersonKrw: alloc.perPersonDutchPayKrw,
      genrankUrl: game.genrankUrl,
    }))
    .sort((a, b) => a.perPersonKrw - b.perPersonKrw || b.discountPercent - a.discountPercent);
}

/**
 * Measures how many games and 8-week AI mentions allow an entire party of size
 * 2..6 to play on a single paid purchase (including 1+1 gift copy bundles),
 * assuming everyone starts unowned and guest hardware requirements are met.
 */
export function computePartySizeCoverage8w(
  games: EnrichedGameRecord[]
): PartySizeCoverageRow[] {
  const totalMentions8w = games.reduce((sum, g) => sum + g.totalMentions8w, 0);

  return [2, 3, 4, 5, 6].map((partySize) => {
    const seats: PartySeatInput[] = Array.from({ length: partySize }, (_, i) => ({
      id: `cov-${i + 1}`,
      name: i === 0 ? '나' : `친구 ${i + 1}`,
      ownsGame: false,
      source: 'preset',
    }));

    let oneCopyGameCount = 0;
    let freeGameCount = 0;
    let oneCopyMentions8w = 0;

    for (const g of games) {
      const alloc = allocatePartySeats(g, seats);
      if (!alloc.canEveryonePlay) continue;
      if (g.inviteMode === 'FREE_TO_PLAY') {
        freeGameCount++;
      } else if (alloc.copiesToBuy === 1) {
        oneCopyGameCount++;
        oneCopyMentions8w += g.totalMentions8w;
      }
    }

    return {
      partySize,
      oneCopyGameCount,
      freeGameCount,
      oneCopyMentions8w,
      totalMentions8w,
      sharePercent:
        totalMentions8w > 0
          ? Number(((oneCopyMentions8w / totalMentions8w) * 100).toFixed(1))
          : 0,
    };
  });
}
