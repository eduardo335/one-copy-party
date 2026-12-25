import { formatKrw } from './seat-allocator';
import type { EnrichedGameRecord, LivePadStatus, LivePartyRoom, PartySeatInput, SeatAllocationResult } from '../types';

export function roomToSeatInputs(room: LivePartyRoom): PartySeatInput[] {
  return room.seats.slice(0, room.partySize).map((s) => ({
    id: `seat-${s.seatIndex + 1}`,
    name: s.nickname || (s.seatIndex === 0 ? '나' : `친구 ${s.seatIndex + 1}`),
    ownsGame: s.ownsGame,
    source: 'manual',
  }));
}

export function describePadStatus(status: LivePadStatus, count: number): { label: string; cls: string } {
  switch (status) {
    case 'detected':
      return { label: `패드 ${Math.max(1, count)}대 감지(기기)`, cls: 'badge-ok' };
    case 'manual_yes':
      return { label: '패드 있음(수동)', cls: 'badge-ok' };
    case 'manual_no':
      return { label: '키보드만(수동)', cls: 'badge-warn' };
    default:
      return { label: '미확인', cls: 'badge-neutral' };
  }
}

export function buildLiveRoomInviteText(
  room: LivePartyRoom,
  game: EnrichedGameRecord,
  allocation: SeatAllocationResult,
  roomUrl: string
): string {
  const joinedCount = room.seats.filter((s) => s.joined).length;
  const lines: string[] = [
    `[실시간 협동게임 티켓] ${game.displayNameKo} (${joinedCount}/${room.partySize}명 탑승)`,
    `• 판정: ${allocation.verdictBadgeKo}`,
  ];
  if (allocation.savedKrw > 0) {
    lines.push(
      `• 절약: 미보유자 각자 구매 ${formatKrw(allocation.naiveAdditionalCostKrw)} → ${formatKrw(
        allocation.smartAdditionalCostKrw
      )} (${formatKrw(allocation.savedKrw)} 절약)`
    );
  }
  if (allocation.copiesToBuy > 0) {
    lines.push(`• 1/N 정산: ${allocation.dutchPaySplit.summaryKo}`);
  }
  lines.push('• 현재 탑승 현황:');
  room.seats.slice(0, room.partySize).forEach((s, idx) => {
    const assignment = allocation.seatAssignments[idx];
    const pad = describePadStatus(s.padStatus, s.detectedPadCount).label;
    const statusText = s.joined ? '탑승 완료' : '대기 중';
    const roleText = assignment ? assignment.roleLabelKo : '';
    lines.push(`  - ${s.nickname}: ${statusText} · ${roleText} · ${pad}`);
  });
  lines.push(`• 내 좌석 받기: ${roomUrl}`);
  lines.push(`• 출처: GenRank.com (${game.genrankUrl})`);
  return lines.join('\n');
}
