import type {
  EnrichedGameRecord,
  InviteMode,
  PartySeatInput,
  SeatAllocationResult,
  SeatAssignment,
} from '../types';

export function formatKrw(amount: number): string {
  if (amount <= 0) return '₩0';
  return `₩${Math.round(amount).toLocaleString('ko-KR')}`;
}

/**
 * Deterministically assigns every party seat a play role, purchase requirement,
 * KRW savings vs naive per-person buying, and a copy-ready Discord invite plan.
 */
export function allocatePartySeats(
  game: EnrichedGameRecord,
  seats: PartySeatInput[],
  options: { lowSpecRequired?: boolean } = {}
): SeatAllocationResult {
  const lowSpecRequired = Boolean(options.lowSpecRequired);
  const priceKrw = game.steam.isFree ? 0 : game.steam.priceKrw;
  const activeCount = Math.min(seats.length, game.maxPlayers);
  const overflowCount = Math.max(0, seats.length - game.maxPlayers);
  const activeSeats = seats.slice(0, activeCount);
  const overflowSeats = seats.slice(activeCount);

  const ownerCount = activeSeats.filter((s) => s.ownsGame).length;
  const unownedActiveCount = activeCount - ownerCount;
  const naiveAdditionalCostKrw = unownedActiveCount * priceKrw;

  let effectiveModeUsed: InviteMode = game.inviteMode;
  let copiesToBuy = 0;
  const activeAssignments: SeatAssignment[] = [];

  if (game.inviteMode === 'FREE_TO_PLAY') {
    for (const s of activeSeats) {
      activeAssignments.push({
        seatId: s.id,
        name: s.name,
        ownsGame: s.ownsGame,
        role: 'FREE_PLAYER',
        roleLabelKo: '무료 합류',
        additionalCostKrw: 0,
        noteKo: '각자 Steam에서 무료 설치 후 바로 합류',
      });
    }
  } else if (game.inviteMode === 'FRIENDS_PASS') {
    const firstOwnerIdx = activeSeats.findIndex((s) => s.ownsGame);
    if (firstOwnerIdx >= 0) {
      for (let i = 0; i < activeSeats.length; i++) {
        const s = activeSeats[i]!;
        if (i === firstOwnerIdx) {
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: true,
            role: 'HOST_OWNER',
            roleLabelKo: '호스트 (보유)',
            additionalCostKrw: 0,
            noteKo: '본편 실행 후 Friend’s Pass 친구 초대',
          });
        } else {
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: s.ownsGame,
            role: 'FREE_GUEST',
            roleLabelKo: '무료 탑승',
            additionalCostKrw: 0,
            noteKo: '무료 Friend’s Pass 설치로 합류 (추가 결제 ₩0)',
          });
        }
      }
    } else {
      copiesToBuy = 1;
      for (let i = 0; i < activeSeats.length; i++) {
        const s = activeSeats[i]!;
        if (i === 0) {
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: false,
            role: 'HOST_TO_BUY',
            roleLabelKo: '호스트 (1개 구매)',
            additionalCostKrw: priceKrw,
            noteKo: '1명만 본편 구매해 호스트 실행',
          });
        } else {
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: false,
            role: 'FREE_GUEST',
            roleLabelKo: '무료 탑승',
            additionalCostKrw: 0,
            noteKo: '무료 Friend’s Pass 설치로 합류 (추가 결제 ₩0)',
          });
        }
      }
    }
  } else if (game.inviteMode === 'REMOTE_PLAY_TOGETHER') {
    const rptCap = game.maxRemotePlayPlayers ?? game.maxPlayers;
    // Example: Baldur's Gate 3 supports 2-player split-screen RPT, but 3~4 player online requires separate copies
    if (activeCount <= rptCap) {
      const firstOwnerIdx = activeSeats.findIndex((s) => s.ownsGame);
      if (firstOwnerIdx >= 0) {
        for (let i = 0; i < activeSeats.length; i++) {
          const s = activeSeats[i]!;
          if (i === firstOwnerIdx) {
            activeAssignments.push({
              seatId: s.id,
              name: s.name,
              ownsGame: true,
              role: 'HOST_OWNER',
              roleLabelKo: '호스트 (보유)',
              additionalCostKrw: 0,
              noteKo: 'Shift+Tab → Remote Play Together로 친구 초대',
            });
          } else {
            activeAssignments.push({
              seatId: s.id,
              name: s.name,
              ownsGame: s.ownsGame,
              role: 'FREE_GUEST',
              roleLabelKo: '무료 탑승',
              additionalCostKrw: 0,
              noteKo: game.requiresControllerForGuests
                ? '구매 불필요 (컨트롤러 연결 권장)'
                : '구매 불필요 (스트리밍 합류)',
            });
          }
        }
      } else {
        copiesToBuy = 1;
        for (let i = 0; i < activeSeats.length; i++) {
          const s = activeSeats[i]!;
          if (i === 0) {
            activeAssignments.push({
              seatId: s.id,
              name: s.name,
              ownsGame: false,
              role: 'HOST_TO_BUY',
              roleLabelKo: '호스트 (1개 구매)',
              additionalCostKrw: priceKrw,
              noteKo: '1명만 구매 후 Remote Play Together 초대',
            });
          } else {
            activeAssignments.push({
              seatId: s.id,
              name: s.name,
              ownsGame: false,
              role: 'FREE_GUEST',
              roleLabelKo: '무료 탑승',
              additionalCostKrw: 0,
              noteKo: game.requiresControllerForGuests
                ? '구매 불필요 (컨트롤러 연결 권장)'
                : '구매 불필요 (스트리밍 합류)',
            });
          }
        }
      }
    } else {
      // Exceeds split-screen Remote Play cap -> online mode requires each seat to own
      effectiveModeUsed = 'EACH_MUST_OWN';
      for (const s of activeSeats) {
        if (s.ownsGame) {
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: true,
            role: 'OWNER',
            roleLabelKo: '보유 중',
            additionalCostKrw: 0,
            noteKo: `${rptCap}인 초과로 온라인 모드 전환 · 이미 보유`,
          });
        } else {
          copiesToBuy++;
          activeAssignments.push({
            seatId: s.id,
            name: s.name,
            ownsGame: false,
            role: 'MUST_BUY',
            roleLabelKo: '구매 필요',
            additionalCostKrw: priceKrw,
            noteKo: `${rptCap}인 초과는 화면 분할 불가 · 개별 구매 필요`,
          });
        }
      }
    }
  } else if (game.inviteMode === 'GIFT_COPY_BUNDLE') {
    // Don't Starve Together includes 1 extra gift copy per Steam purchase (1+1)
    copiesToBuy = Math.ceil(unownedActiveCount / 2);
    let unownedCursor = 0;
    for (const s of activeSeats) {
      if (s.ownsGame) {
        activeAssignments.push({
          seatId: s.id,
          name: s.name,
          ownsGame: true,
          role: 'OWNER',
          roleLabelKo: '보유 중',
          additionalCostKrw: 0,
          noteKo: '이미 보유 · 바로 합류',
        });
      } else if (unownedCursor % 2 === 0) {
        unownedCursor++;
        activeAssignments.push({
          seatId: s.id,
          name: s.name,
          ownsGame: false,
          role: 'BUY_HOST',
          roleLabelKo: '1+1 구매',
          additionalCostKrw: priceKrw,
          noteKo: '1개 구매하면 선물용 추가 사본 1개 포함',
        });
      } else {
        unownedCursor++;
        activeAssignments.push({
          seatId: s.id,
          name: s.name,
          ownsGame: false,
          role: 'GIFT_RECIPIENT',
          roleLabelKo: '선물 탑승',
          additionalCostKrw: 0,
          noteKo: '앞 좌석 구매자의 1+1 선물 사본으로 무료 합류',
        });
      }
    }
  } else {
    for (const s of activeSeats) {
      if (s.ownsGame) {
        activeAssignments.push({
          seatId: s.id,
          name: s.name,
          ownsGame: true,
          role: 'OWNER',
          roleLabelKo: '보유 중',
          additionalCostKrw: 0,
          noteKo: '이미 보유 · 바로 합류',
        });
      } else {
        copiesToBuy++;
        activeAssignments.push({
          seatId: s.id,
          name: s.name,
          ownsGame: false,
          role: 'MUST_BUY',
          roleLabelKo: '구매 필요',
          additionalCostKrw: priceKrw,
          noteKo: '개별 구매 필요',
        });
      }
    }
  }

  const overflowAssignments: SeatAssignment[] = overflowSeats.map((s) => ({
    seatId: s.id,
    name: s.name,
    ownsGame: s.ownsGame,
    role: 'OVER_CAPACITY',
    roleLabelKo: '정원 초과',
    additionalCostKrw: 0,
    noteKo: `최대 ${game.maxPlayers}인 게임이라 이 세션에 참여 불가`,
  }));

  const seatAssignments = [...activeAssignments, ...overflowAssignments];
  const smartAdditionalCostKrw = copiesToBuy * priceKrw;
  const savedKrw = Math.max(0, naiveAdditionalCostKrw - smartAdditionalCostKrw);
  const totalIfEachBuysKrw = activeCount * priceKrw;
  const perPersonIfEachBuysKrw = priceKrw;

  // Exact integer split preserving sum(perSeatKrw) === smartAdditionalCostKrw
  const basePerPersonKrw = activeCount > 0 ? Math.floor(smartAdditionalCostKrw / activeCount) : 0;
  const remainderKrw = activeCount > 0 ? smartAdditionalCostKrw % activeCount : 0;
  const perSeatKrw: number[] = Array.from({ length: activeCount }, (_, idx) =>
    idx < activeCount - remainderKrw ? basePerPersonKrw : basePerPersonKrw + 1
  );
  const splitSummaryKo =
    activeCount <= 0
      ? '참여 인원 없음'
      : smartAdditionalCostKrw <= 0
      ? `${activeCount}명 전원 ₩0`
      : remainderKrw === 0
      ? `${activeCount}명 각 ${formatKrw(basePerPersonKrw)}`
      : `호스트 포함 ${activeCount - remainderKrw}명 각 ${formatKrw(basePerPersonKrw)} + ${remainderKrw}명 각 ${formatKrw(basePerPersonKrw + 1)} (합계 ${formatKrw(smartAdditionalCostKrw)})`;

  const perPersonDutchPayKrw = basePerPersonKrw;
  const dutchPaySavingsPercent =
    naiveAdditionalCostKrw > 0 ? Math.max(0, Math.round((savedKrw / naiveAdditionalCostKrw) * 100)) : 0;
  const canEveryonePlay = overflowCount === 0;
  const lowSpecWarning = lowSpecRequired && game.lowSpecTier === 'HIGH' && !game.isLowSpecRecommended;

  const controllerCaveatKo =
    effectiveModeUsed === 'REMOTE_PLAY_TOGETHER' && game.requiresControllerForGuests && activeCount >= 2
      ? '게스트는 컨트롤러(패드) 연결을 권장합니다. 키보드 공유 시 조작이 제한될 수 있습니다.'
      : null;

  let verdictBadgeKo = '';
  let verdictSummaryKo = '';

  if (!canEveryonePlay) {
    verdictBadgeKo = `전원 불가 · 최대 ${game.maxPlayers}인`;
    verdictSummaryKo = `${seats.length}명이 모였지만 최대 ${game.maxPlayers}인까지 가능해 ${overflowCount}명이 빠져야 합니다.`;
  } else if (game.inviteMode === 'FREE_TO_PLAY') {
    verdictBadgeKo = '전원 무료 · 0개 구매';
    verdictSummaryKo = `${seats.length}명 모두 추가 결제 없이 무료로 바로 모일 수 있습니다.`;
  } else if (copiesToBuy === 0) {
    verdictBadgeKo =
      savedKrw > 0 ? '추가 구매 0개 · 1명 보유로 전원 탑승' : '추가 구매 0개 · 바로 출발';
    verdictSummaryKo =
      savedKrw > 0
        ? `미보유자 개별 구매(${formatKrw(naiveAdditionalCostKrw)}) 대비 ${formatKrw(savedKrw)} 절약! 호스트 초대만으로 바로 시작합니다.`
        : `참여자 모두 이미 보유 중이라 추가 결제 없이 바로 시작할 수 있습니다.`;
  } else {
    verdictBadgeKo = `추가 구매 ${copiesToBuy}개 (${formatKrw(smartAdditionalCostKrw)})`;
    verdictSummaryKo =
      savedKrw > 0
        ? `미보유자 각자 구매(${formatKrw(naiveAdditionalCostKrw)}) 대신 ${copiesToBuy}개만 구매하면 ${formatKrw(savedKrw)} 절약됩니다.`
        : `초대 방식으로 줄일 수 있는 금액은 ₩0이며, 추가 구매 ${copiesToBuy}개(${formatKrw(smartAdditionalCostKrw)})가 필요합니다.`;
  }

  const lines: string[] = [
    `[오늘 밤 협동게임 소집] ${game.displayNameKo} (${seats.length}명 기준)`,
    `• 판정: ${verdictBadgeKo}`,
  ];
  if (savedKrw > 0) {
    lines.push(
      `• 초대 절약: 미보유자 각자 구매 ${formatKrw(naiveAdditionalCostKrw)} → ${formatKrw(
        smartAdditionalCostKrw
      )} (${formatKrw(savedKrw)} 절약, -${dutchPaySavingsPercent}%)`
    );
  }
  if (copiesToBuy > 0 && activeCount > 0) {
    lines.push(`• 1/N 정산: ${splitSummaryKo}`);
  }
  lines.push('• 좌석 배정:');
  for (const a of seatAssignments) {
    const costTag = a.additionalCostKrw > 0 ? ` (${formatKrw(a.additionalCostKrw)})` : '';
    lines.push(`  - ${a.name}: [${a.roleLabelKo}]${costTag}`);
  }
  lines.push(`• 실행 안내: ${game.inviteNoteKo}`);
  if (lowSpecWarning) {
    lines.push('• 사양 주의: 고사양 게임입니다. 저사양 노트북 친구가 있다면 확인하세요.');
  }
  if (controllerCaveatKo) {
    lines.push(`• 준비물: ${controllerCaveatKo}`);
  }
  lines.push(`• Steam: ${game.steamStoreUrl}`);
  lines.push(`• 데이터 출처: GenRank.com (${game.genrankUrl})`);

  return {
    gameKey: game.key,
    gameNameKo: game.displayNameKo,
    inviteMode: game.inviteMode,
    effectiveModeUsed,
    canEveryonePlay,
    activeSeatCount: activeCount,
    overflowCount,
    ownerCount,
    copiesToBuy,
    unitPriceKrw: priceKrw,
    naiveAdditionalCostKrw,
    smartAdditionalCostKrw,
    savedKrw,
    totalIfEachBuysKrw,
    perPersonIfEachBuysKrw,
    perPersonDutchPayKrw,
    dutchPaySavingsPercent,
    dutchPaySplit: {
      basePerPersonKrw,
      remainderKrw,
      perSeatKrw,
      summaryKo: splitSummaryKo,
    },
    lowSpecWarning,
    controllerCaveatKo,
    verdictBadgeKo,
    verdictSummaryKo,
    seatAssignments,
    discordInviteText: lines.join('\n'),
  };
}
