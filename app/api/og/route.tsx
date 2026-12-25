import { ImageResponse } from 'next/og';
import { NextRequest } from 'next/server';
import { buildAiSeatingStage } from '@/lib/engine/ai-seating';
import { computePartySizeCoverage8w } from '@/lib/engine/overpayment';
import { roomToSeatInputs } from '@/lib/engine/room-utils';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import { loadLiveRoom } from '@/lib/storage/room-store';
import type { PartySeatInput } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cachedFontData: ArrayBuffer | null = null;
let fontLoadAttempted = false;

async function loadKoreanFont(): Promise<ArrayBuffer | null> {
  if (fontLoadAttempted) return cachedFontData;
  fontLoadAttempted = true;
  try {
    const cssRes = await fetch(
      'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@700&display=swap',
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; U; Android 2.2) AppleWebKit/533.1',
        },
      }
    );
    if (!cssRes.ok) return null;
    const css = await cssRes.text();
    const match = css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.(?:ttf|otf|woff))\)/i);
    if (!match?.[1]) return null;
    const fontRes = await fetch(match[1]);
    if (!fontRes.ok) return null;
    cachedFontData = await fontRes.arrayBuffer();
    return cachedFontData;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const roomCode = sp.get('room')?.trim();
  const gameKey = sp.get('game')?.trim();
  const seatsParam = sp.get('seats')?.trim();
  const ownersParam = sp.get('owners')?.trim();
  const view = sp.get('view')?.trim();
  const editionParam = sp.get('edition')?.trim() || null;

  const [loaded, fontData] = await Promise.all([loadEditionBundle(editionParam), loadKoreanFont()]);

  const hasKoFont = Boolean(fontData);
  const fontFamily = hasKoFont ? 'Noto Sans KR' : 'sans-serif';
  const fonts = fontData
    ? [{ name: 'Noto Sans KR', data: fontData, style: 'normal' as const, weight: 700 as const }]
    : undefined;

  let badgeText = 'AI SEATING · GENRANK × STEAM';
  let badgeBg = '#FFF1F2';
  let badgeFg = '#9F1239';
  let titleText = hasKoFont
    ? 'AI 6곳 첫 등장 게임, 4명 앉혀봤다'
    : 'We Seated 4 Friends in 6 AI Picks';
  let subtitleText = hasKoFont
    ? '같은 AI 답변 안에서 아무도 안 빠지는 1카피 대안 찾기 · 실시간 탑승 티켓'
    : 'Find 1-copy co-op picks inside the same AI answers.';
  let footLeft = loaded.ok ? `WEEK ${loaded.bundle.latestWeekStart}` : 'LIVE DATA';
  const footRight = 'Source: GenRank.com';
  let highlightBig = '0/6 → 4/6';
  let highlightSub = hasKoFont ? '4인 1카피 재배정' : '4P REASSIGNED';

  if (roomCode) {
    const loadedRoom = await loadLiveRoom(roomCode);
    if (loadedRoom.ok) {
      const { room } = loadedRoom;
      const roomBundleRes = await loadEditionBundle(room.editionRev);
      const bundle = roomBundleRes.ok ? roomBundleRes.bundle : loaded.ok ? loaded.bundle : null;
      const game = bundle?.games.find((g) => g.key === room.gameKey);
      if (game) {
        const alloc = allocatePartySeats(game, roomToSeatInputs(room), {
          lowSpecRequired: room.lowSpecRequired,
        });
        const joined = room.seats.slice(0, room.partySize).filter((s) => s.joined).length;
        badgeText = `LIVE TICKET · ${joined}/${room.partySize} JOINED`;
        badgeBg = alloc.smartAdditionalCostKrw === 0 ? '#ECFDF5' : '#FFFBEB';
        badgeFg = alloc.smartAdditionalCostKrw === 0 ? '#065F46' : '#92400E';
        titleText = hasKoFont ? game.displayNameKo : game.displayNameEn;
        subtitleText = hasKoFont
          ? `${room.partySize}인 실시간 탑승 티켓 · 추가 구매 ${alloc.copiesToBuy}개 (${formatKrw(alloc.smartAdditionalCostKrw)})`
          : `${room.partySize}P Live Ticket · Buy ${alloc.copiesToBuy}`;
        highlightBig = formatKrw(alloc.smartAdditionalCostKrw);
        highlightSub =
          alloc.smartAdditionalCostKrw === 0
            ? hasKoFont
              ? '추가 결제 ₩0 · 출발!'
              : 'ZERO TO PAY'
            : hasKoFont
            ? `1인당 ${formatKrw(alloc.dutchPaySplit.basePerPersonKrw)}`
            : 'EACH';
        footLeft = `ROOM ${room.code.toUpperCase()} · WEEK ${bundle!.latestWeekStart}`;
      }
    }
  } else if (loaded.ok && gameKey) {
    const game = loaded.bundle.games.find((g) => g.key === gameKey);
    if (game) {
      const parsedSeats = Number(seatsParam);
      const partySize =
        Number.isInteger(parsedSeats) && parsedSeats >= 2 && parsedSeats <= 6 ? parsedSeats : 4;
      const safeOwners =
        ownersParam && /^[01]{1,6}$/.test(ownersParam) ? ownersParam : '0'.repeat(partySize);
      const seats: PartySeatInput[] = Array.from({ length: partySize }, (_, i) => ({
        id: `og-${i}`,
        name: i === 0 ? '나' : `친구 ${i + 1}`,
        ownsGame: safeOwners[i] === '1',
        source: 'preset',
      }));
      const alloc = allocatePartySeats(game, seats);

      badgeText = `${partySize}P TICKET · BUY ${alloc.copiesToBuy}`;
      badgeBg = !alloc.canEveryonePlay ? '#FFF1F2' : '#ECFDF5';
      badgeFg = !alloc.canEveryonePlay ? '#9F1239' : '#065F46';
      titleText = hasKoFont ? game.displayNameKo : game.displayNameEn;
      const collected = game.steam.fetchedAt ? game.steam.fetchedAt.slice(0, 10) : '최근';
      subtitleText = hasKoFont
        ? `${partySize}인 기준 · ${alloc.verdictBadgeKo} · Steam ${game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)} (${collected} 수집)`
        : `${partySize}P · ${alloc.verdictBadgeKo} (${collected})`;
      highlightBig = !alloc.canEveryonePlay
        ? `${game.maxPlayers}P`
        : alloc.smartAdditionalCostKrw === 0
        ? '₩0'
        : formatKrw(alloc.dutchPaySplit.basePerPersonKrw);
      highlightSub = !alloc.canEveryonePlay
        ? hasKoFont
          ? '최대 정원 (초과)'
          : 'MAX CAP'
        : alloc.smartAdditionalCostKrw === 0
        ? hasKoFont
          ? '추가 구매 없음'
          : 'NO PURCHASE'
        : hasKoFont
        ? `${partySize}인 1/N 인당`
        : 'PER PERSON';
      footLeft = `WEEK ${loaded.bundle.latestWeekStart} · ${game.genrankPrimarySlug}`;
    }
  } else if (loaded.ok) {
    if (view === 'analysis') {
      const cov = computePartySizeCoverage8w(loaded.bundle.games);
      const twoPct = cov.find((r) => r.partySize === 2)?.sharePercent ?? 0;
      const fourPct = cov.find((r) => r.partySize === 4)?.sharePercent ?? 0;
      badgeText = `${loaded.bundle.omissionReport.weeksCount}-WEEK PARTY SIZE COVERAGE`;
      badgeBg = '#FFFBEB';
      badgeFg = '#92400E';
      titleText = hasKoFont
        ? '인원이 늘수록 1카피 게임 급감'
        : '1-Copy Games Drop as Party Grows';
      subtitleText = hasKoFont
        ? `${loaded.bundle.omissionReport.weekRange.from} ~ ${loaded.bundle.omissionReport.weekRange.to} · 23종 매핑 기준`
        : `${loaded.bundle.omissionReport.weekRange.from} to ${loaded.bundle.omissionReport.weekRange.to}`;
      highlightBig = `${twoPct}%→${fourPct}%`;
      highlightSub = hasKoFont ? '2인 → 4인 언급 비율' : '2P TO 4P SHARE';
    } else {
      const stage = buildAiSeatingStage(
        loaded.bundle.latestWeekResponses,
        loaded.bundle.games,
        4,
        { questionSlug: loaded.bundle.primaryQuestionSlug }
      );
      badgeText = `WEEK ${stage.weekStart} · ${stage.totalModels} AI RESPONSES`;
      highlightBig = `${stage.firstMentionFitCount}/${stage.totalModels}→${stage.reassignedOneCopyCount}/${stage.totalModels}`;
      highlightSub = hasKoFont ? '첫 등장 → 같은 답변 재배정' : 'FIRST TO REASSIGNED';
      footLeft = `WEEK ${stage.weekStart} · gaming-pc-best-general-2`;
    }
  }

  const imageRes = new ImageResponse(
    (
      <div
        style={{
          width: '1200px',
          height: '630px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#F4F1EA',
          padding: '56px',
          fontFamily,
          color: '#18181B',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            backgroundColor: '#FFFFFF',
            border: '4px solid #18181B',
            borderRadius: '14px',
            padding: '44px 52px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'flex',
                padding: '10px 20px',
                borderRadius: '8px',
                border: `2px solid ${badgeFg}`,
                backgroundColor: badgeBg,
                color: badgeFg,
                fontSize: 22,
                fontWeight: 700,
              }}
            >
              {badgeText}
            </div>
            <div style={{ display: 'flex', fontSize: 22, color: '#52525B', fontWeight: 700 }}>
              {footRight}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: '28px',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', fontSize: 46, fontWeight: 700, lineHeight: 1.22 }}>
                {titleText}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 23,
                  color: '#52525B',
                  marginTop: '16px',
                  lineHeight: 1.4,
                }}
              >
                {subtitleText}
              </div>
            </div>

            {highlightBig && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  flexShrink: 0,
                  padding: '20px 24px',
                  backgroundColor: '#18181B',
                  color: '#F4F1EA',
                  borderRadius: '10px',
                  maxWidth: '340px',
                }}
              >
                <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, lineHeight: 1 }}>
                  {highlightBig}
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 15,
                    marginTop: '10px',
                    color: '#D4D4D8',
                    textAlign: 'right',
                    lineHeight: 1.35,
                  }}
                >
                  {highlightSub}
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '2px dashed #A1A1AA',
              paddingTop: '22px',
              fontSize: 20,
              color: '#3F3F46',
              fontWeight: 700,
            }}
          >
            <div style={{ display: 'flex' }}>{footLeft}</div>
            <div style={{ display: 'flex' }}>one-copy-party</div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts,
    }
  );

  return new Response(imageRes.body, {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': roomCode
        ? 'no-store, max-age=0'
        : 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
