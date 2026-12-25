import { describe, expect, it } from 'vitest';
import { allocatePartySeats } from '@/lib/engine/seat-allocator';
import type { EnrichedGameRecord, PartySeatInput } from '@/lib/types';

function makeGame(overrides: Partial<EnrichedGameRecord> = {}): EnrichedGameRecord {
  return {
    key: 'overcooked-2',
    genrankEntityIds: ['id-1'],
    genrankPrimarySlug: 'overcooked-2',
    displayNameKo: '오버쿡드! 2',
    displayNameEn: 'Overcooked! 2',
    aliases: ['Overcooked! 2'],
    steamAppId: 728880,
    maxPlayers: 4,
    maxRemotePlayPlayers: 4,
    inviteMode: 'REMOTE_PLAY_TOGETHER',
    requiresControllerForGuests: true,
    inviteNoteKo: 'Remote Play Together 초대',
    officialRuleUrl: 'https://store.steampowered.com/app/728880/',
    lowSpecTier: 'LOW',
    genrankUrl: 'https://www.genrank.com/ko-kr/e/overcooked-2',
    steamStoreUrl: 'https://store.steampowered.com/app/728880/',
    weeksMentioned: 8,
    totalMentions8w: 34,
    latestWeekMentions: 3,
    latestWeekModels: ['ChatGPT'],
    matrixRank4w: 1,
    matrixMentions4w: 30,
    matrixTrials4w: 168,
    isLowSpecRecommended: false,
    steam: {
      appId: 728880,
      name: 'Overcooked! 2',
      isFree: false,
      priceKrw: 6500,
      initialPriceKrw: 26000,
      discountPercent: 75,
      headerImageUrl: 'https://example.com/header.jpg',
      steamHasRemotePlay: true,
      steamHasOnlineCoop: true,
      steamHasSharedSplitCoop: true,
      steamControllerSupport: 'FULL',
      fetchedAt: '2026-12-25T00:00:00Z',
    },
    ...overrides,
  };
}

function makeSeats(owners: boolean[]): PartySeatInput[] {
  return owners.map((ownsGame, idx) => ({
    id: `seat-${idx + 1}`,
    name: `친구 ${idx + 1}`,
    ownsGame,
    source: 'manual',
  }));
}

describe('allocatePartySeats', () => {
  it('REMOTE_PLAY_TOGETHER with 1 owner among 4 players costs ₩0 additional and saves 3 copies', () => {
    const res = allocatePartySeats(makeGame(), makeSeats([true, false, false, false]));
    expect(res.canEveryonePlay).toBe(true);
    expect(res.copiesToBuy).toBe(0);
    expect(res.naiveAdditionalCostKrw).toBe(19500);
    expect(res.smartAdditionalCostKrw).toBe(0);
    expect(res.savedKrw).toBe(19500);
    expect(res.seatAssignments[0]?.role).toBe('HOST_OWNER');
    expect(res.seatAssignments.slice(1).every((s) => s.role === 'FREE_GUEST')).toBe(true);
    expect(res.controllerCaveatKo).toBeTruthy();
    expect(res.discordInviteText).toContain('₩19,500 절약');
  });

  it('REMOTE_PLAY_TOGETHER with 0 owners among 4 players requires only 1 copy', () => {
    const res = allocatePartySeats(makeGame(), makeSeats([false, false, false, false]));
    expect(res.copiesToBuy).toBe(1);
    expect(res.smartAdditionalCostKrw).toBe(6500);
    expect(res.savedKrw).toBe(19500);
    expect(res.perPersonIfEachBuysKrw).toBe(6500);
    expect(res.perPersonDutchPayKrw).toBe(1625);
    expect(res.dutchPaySavingsPercent).toBe(75);
    expect(res.dutchPaySplit.perSeatKrw).toEqual([1625, 1625, 1625, 1625]);
    expect(res.discordInviteText).toContain('4명 각 ₩1,625');
    expect(res.seatAssignments[0]?.role).toBe('HOST_TO_BUY');
  });

  it('preserves exact KRW total when dividing 6,500 among 3 players (2,166 + 2,167 + 2,167)', () => {
    const res = allocatePartySeats(makeGame(), makeSeats([false, false, false]));
    expect(res.smartAdditionalCostKrw).toBe(6500);
    expect(res.dutchPaySplit.basePerPersonKrw).toBe(2166);
    expect(res.dutchPaySplit.remainderKrw).toBe(2);
    expect(res.dutchPaySplit.perSeatKrw).toEqual([2166, 2167, 2167]);
    const sum = res.dutchPaySplit.perSeatKrw.reduce((a, b) => a + b, 0);
    expect(sum).toBe(6500);
    expect(res.discordInviteText).toContain('호스트 포함 1명 각 ₩2,166 + 2명 각 ₩2,167');
  });

  it('Stardew Valley supports 4P Remote Play (1 copy) and 5P PC online (5 copies, canEveryonePlay true)', () => {
    const stardew = makeGame({
      key: 'stardew-valley',
      displayNameKo: '스타듀 밸리',
      maxPlayers: 8,
      maxRemotePlayPlayers: 4,
      inviteMode: 'REMOTE_PLAY_TOGETHER',
      steam: { ...makeGame().steam, priceKrw: 9600 },
    });
    const res4 = allocatePartySeats(stardew, makeSeats([false, false, false, false]));
    expect(res4.canEveryonePlay).toBe(true);
    expect(res4.copiesToBuy).toBe(1);
    expect(res4.effectiveModeUsed).toBe('REMOTE_PLAY_TOGETHER');

    const res5 = allocatePartySeats(stardew, makeSeats([false, false, false, false, false]));
    expect(res5.canEveryonePlay).toBe(true);
    expect(res5.overflowCount).toBe(0);
    expect(res5.effectiveModeUsed).toBe('EACH_MUST_OWN');
    expect(res5.copiesToBuy).toBe(5);
    expect(res5.savedKrw).toBe(0);
    expect(res5.dutchPaySavingsPercent).toBe(0);
  });

  it('Lethal Company 4P with 1 owner reports 0% invite savings (no false 25% discount)', () => {
    const lethal = makeGame({
      key: 'lethal-company',
      displayNameKo: '리썰 컴퍼니',
      maxPlayers: 4,
      inviteMode: 'EACH_MUST_OWN',
      steam: { ...makeGame().steam, priceKrw: 11000 },
    });
    const res = allocatePartySeats(lethal, makeSeats([true, false, false, false]));
    expect(res.copiesToBuy).toBe(3);
    expect(res.naiveAdditionalCostKrw).toBe(33000);
    expect(res.smartAdditionalCostKrw).toBe(33000);
    expect(res.savedKrw).toBe(0);
    expect(res.dutchPaySavingsPercent).toBe(0);
  });

  it('FRIENDS_PASS (2-player only) blocks overflow seats on a 4-player party', () => {
    const game = makeGame({
      key: 'it-takes-two',
      displayNameKo: '잇 테이크 투',
      maxPlayers: 2,
      maxRemotePlayPlayers: 2,
      inviteMode: 'FRIENDS_PASS',
      requiresControllerForGuests: false,
      steam: { ...makeGame().steam, priceKrw: 8800 },
    });
    const res = allocatePartySeats(game, makeSeats([true, false, false, false]));
    expect(res.canEveryonePlay).toBe(false);
    expect(res.overflowCount).toBe(2);
    expect(res.copiesToBuy).toBe(0);
    expect(res.savedKrw).toBe(8800);
    expect(res.seatAssignments.filter((s) => s.role === 'OVER_CAPACITY')).toHaveLength(2);
  });

  it('BG3 Remote Play cap (2) falls back to EACH_MUST_OWN for 4 online players', () => {
    const bg3 = makeGame({
      key: 'baldurs-gate-3',
      maxPlayers: 4,
      maxRemotePlayPlayers: 2,
      inviteMode: 'REMOTE_PLAY_TOGETHER',
      lowSpecTier: 'HIGH',
      steam: { ...makeGame().steam, priceKrw: 42900 },
    });
    const res2 = allocatePartySeats(bg3, makeSeats([true, false]));
    expect(res2.effectiveModeUsed).toBe('REMOTE_PLAY_TOGETHER');
    expect(res2.copiesToBuy).toBe(0);

    const res4 = allocatePartySeats(bg3, makeSeats([true, false, false, false]), {
      lowSpecRequired: true,
    });
    expect(res4.effectiveModeUsed).toBe('EACH_MUST_OWN');
    expect(res4.copiesToBuy).toBe(3);
    expect(res4.smartAdditionalCostKrw).toBe(128700);
    expect(res4.savedKrw).toBe(0);
    expect(res4.lowSpecWarning).toBe(true);
  });

  it('GIFT_COPY_BUNDLE (1+1) computes ceil(unowned / 2) copies and assigns gift recipients', () => {
    const dst = makeGame({
      key: 'dont-starve-together',
      maxPlayers: 6,
      inviteMode: 'GIFT_COPY_BUNDLE',
      steam: { ...makeGame().steam, priceKrw: 5110 },
    });
    const res = allocatePartySeats(dst, makeSeats([true, false, false, false]));
    expect(res.copiesToBuy).toBe(2); // 3 unowned -> ceil(3/2) = 2
    expect(res.smartAdditionalCostKrw).toBe(10220);
    expect(res.savedKrw).toBe(5110);
    expect(res.seatAssignments.filter((s) => s.role === 'BUY_HOST')).toHaveLength(2);
    expect(res.seatAssignments.filter((s) => s.role === 'GIFT_RECIPIENT')).toHaveLength(1);
  });

  it('FREE_TO_PLAY (Apex Legends 3-player squad) flags 1 overflow seat on a 4-player party', () => {
    const apex = makeGame({
      key: 'apex-legends',
      maxPlayers: 3,
      inviteMode: 'FREE_TO_PLAY',
      steam: { ...makeGame().steam, isFree: true, priceKrw: 0 },
    });
    const res = allocatePartySeats(apex, makeSeats([false, false, false, false]));
    expect(res.canEveryonePlay).toBe(false);
    expect(res.overflowCount).toBe(1);
    expect(res.copiesToBuy).toBe(0);
    expect(res.smartAdditionalCostKrw).toBe(0);
  });

  it('EACH_MUST_OWN charges each unowned active seat', () => {
    const lethal = makeGame({
      key: 'lethal-company',
      maxPlayers: 4,
      inviteMode: 'EACH_MUST_OWN',
      steam: { ...makeGame().steam, priceKrw: 11000 },
    });
    const res = allocatePartySeats(lethal, makeSeats([true, true, false, false]));
    expect(res.canEveryonePlay).toBe(true);
    expect(res.copiesToBuy).toBe(2);
    expect(res.smartAdditionalCostKrw).toBe(22000);
    expect(res.savedKrw).toBe(0);
  });
});
