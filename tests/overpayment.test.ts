import { describe, expect, it } from 'vitest';
import {
  computeOverpaymentReport,
  computePartySizeCoverage8w,
  filterDealsForPartySize,
} from '@/lib/engine/overpayment';
import type { EnrichedGameRecord, OmissionReport8w } from '@/lib/types';

function makeEnriched(
  key: string,
  nameKo: string,
  priceKrw: number,
  inviteMode: EnrichedGameRecord['inviteMode'],
  maxPlayers: number,
  maxRemotePlayPlayers?: number
): EnrichedGameRecord {
  return {
    key,
    genrankEntityIds: [key],
    genrankPrimarySlug: key,
    displayNameKo: nameKo,
    displayNameEn: nameKo,
    aliases: [],
    steamAppId: 100,
    maxPlayers,
    maxRemotePlayPlayers,
    inviteMode,
    requiresControllerForGuests: false,
    inviteNoteKo: 'note',
    officialRuleUrl: 'https://example.com',
    lowSpecTier: 'LOW',
    genrankUrl: `https://www.genrank.com/ko-kr/e/${key}`,
    steamStoreUrl: 'https://store.steampowered.com/app/100/',
    weeksMentioned: 8,
    totalMentions8w: 20,
    latestWeekMentions: 3,
    latestWeekModels: [],
    matrixRank4w: 1,
    matrixMentions4w: 20,
    matrixTrials4w: 100,
    isLowSpecRecommended: false,
    steam: {
      appId: 100,
      name: nameKo,
      isFree: false,
      priceKrw,
      initialPriceKrw: priceKrw,
      discountPercent: 50,
      headerImageUrl: 'https://example.com/h.jpg',
      steamHasRemotePlay: true,
      steamHasOnlineCoop: true,
      steamHasSharedSplitCoop: true,
      steamControllerSupport: 'FULL',
      fetchedAt: '2026-12-25T00:00:00Z',
    },
  };
}

describe('computeOverpaymentReport', () => {
  it('computes exact per-party and 8-week cumulative KRW overpayment plus cheapest 1/N deals', () => {
    const games = [
      makeEnriched('overcooked-2', '오버쿡드! 2', 6500, 'REMOTE_PLAY_TOGETHER', 4, 4),
      makeEnriched('it-takes-two', '잇 테이크 투', 8800, 'FRIENDS_PASS', 2, 2),
      makeEnriched('dst', '돈 스타브 투게더', 5110, 'GIFT_COPY_BUNDLE', 6),
    ];

    const omission: OmissionReport8w = {
      weeksCount: 8,
      weekRange: { from: '2026-11-01', to: '2026-12-20' },
      totalOkResponses: 58,
      twoPlayerLimit: {
        eligibleResponses: 52,
        omittedResponses: 9,
        omittedRate: 0.173,
        totalMentions: 0,
        omittedMentions: 0,
        mentionOmittedRate: 0,
        unmatchedSkipped: 0,
        byModel: [],
        byGame: [],
        samples: [],
      },
      freeInviteOption: {
        eligibleResponses: 56,
        omittedResponses: 46,
        omittedRate: 0.821,
        totalMentions: 83,
        omittedMentions: 30,
        mentionOmittedRate: 0.361,
        unmatchedSkipped: 0,
        byModel: [],
        byGame: [
          { gameKey: 'overcooked-2', gameNameKo: '오버쿡드! 2', mentions: 34, omitted: 20, omittedRate: 0.588 },
          { gameKey: 'it-takes-two', gameNameKo: '잇 테이크 투', mentions: 49, omitted: 10, omittedRate: 0.204 },
        ],
        samples: [],
      },
    };

    const rep = computeOverpaymentReport(games, omission);
    // Overcooked 2: 20 * (3 * 6500) = 390,000
    // It Takes Two: 10 * (1 * 8800) = 88,000
    expect(rep.totalOmittedMentions).toBe(30);
    expect(rep.cumulativeOverpayKrw).toBe(478000);
    expect(rep.averageOverpayPerOmissionKrw).toBe(Math.round(478000 / 30));
    expect(rep.byGame[0]?.gameKey).toBe('overcooked-2');
    expect(rep.byGame[0]?.perPersonOneCopyKrw).toBe(1625);
    expect(rep.cheapestOneCopyDeals[0]?.gameKey).toBe('overcooked-2');
    expect(rep.cheapestOneCopyDeals[0]?.perPersonKrw).toBe(1625);
    expect(rep.cheapestOneCopyDeals[1]?.gameKey).toBe('dst');
    expect(rep.cheapestOneCopyDeals[1]?.perPersonKrw).toBe(2555);
  });

  it('filters one-copy deals strictly for the selected party size and computes coverage drop', () => {
    const games = [
      makeEnriched('portal-2', '포털 2', 2200, 'REMOTE_PLAY_TOGETHER', 2, 2),
      makeEnriched('overcooked-2', '오버쿡드! 2', 6500, 'REMOTE_PLAY_TOGETHER', 4, 4),
    ];

    const deals4 = filterDealsForPartySize(games, 4);
    expect(deals4.map((d) => d.gameKey)).toEqual(['overcooked-2']);

    const cov = computePartySizeCoverage8w(games);
    const row2 = cov.find((r) => r.partySize === 2);
    const row4 = cov.find((r) => r.partySize === 4);
    const row5 = cov.find((r) => r.partySize === 5);
    expect(row2?.oneCopyGameCount).toBe(2);
    expect(row2?.sharePercent).toBe(100);
    expect(row4?.oneCopyGameCount).toBe(1);
    expect(row4?.sharePercent).toBe(50);
    expect(row5?.oneCopyGameCount).toBe(0);
    expect(row5?.sharePercent).toBe(0);
  });
});
