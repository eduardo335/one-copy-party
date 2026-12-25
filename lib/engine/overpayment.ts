import type {
  EnrichedGameRecord,
  GameOverpaymentRow,
  OmissionReport8w,
  OneCopyDeal,
  OverpaymentReport8w,
} from '../types';

/**
 * Combines real 8-week GenRank omission counts with live Steam Store KRW prices
 * to quantify the KRW overpayment risk if a party buys separate copies blindly
 * instead of using Friend's Pass / Remote Play Together.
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
      b.cumulativeOverpayKrw - a.cumulativeOverpayKrw ||
      b.overpayPerPartyKrw - a.overpayPerPartyKrw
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
