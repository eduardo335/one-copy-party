import { ImageResponse } from 'next/og';
import { NextRequest } from 'next/server';
import { formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const runtime = 'nodejs';

let cachedFontData: ArrayBuffer | null = null;
let fontLoadAttempted = false;

async function loadKoreanFont(): Promise<ArrayBuffer | null> {
  if (fontLoadAttempted) return cachedFontData;
  fontLoadAttempted = true;
  try {
    // Request a static TTF/WOFF font from Google Fonts CSS (satori supports TTF/OTF/WOFF, not WOFF2)
    const cssRes = await fetch(
      'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@700&display=swap',
      {
        headers: {
          // Older UA triggers TTF format from Google Fonts so Satori can parse glyphs reliably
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

function inviteLabel(mode: string): { text: string; bg: string; fg: string } {
  switch (mode) {
    case 'FREE_TO_PLAY':
      return { text: 'FREE TO PLAY', bg: '#ECFDF5', fg: '#065F46' };
    case 'FRIENDS_PASS':
      return { text: "1 COPY · FRIEND'S PASS", bg: '#ECFDF5', fg: '#065F46' };
    case 'REMOTE_PLAY_TOGETHER':
      return { text: '1 COPY · REMOTE PLAY', bg: '#ECFDF5', fg: '#065F46' };
    case 'GIFT_COPY_BUNDLE':
      return { text: '1+1 GIFT COPY', bg: '#FFFBEB', fg: '#92400E' };
    default:
      return { text: 'EACH MUST OWN', bg: '#FFF1F2', fg: '#9F1239' };
  }
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const gameKey = sp.get('game')?.trim();
  const view = sp.get('view')?.trim();
  const [loaded, fontData] = await Promise.all([loadEditionBundle(), loadKoreanFont()]);

  const hasKoFont = Boolean(fontData);
  const fontFamily = hasKoFont ? 'Noto Sans KR' : 'sans-serif';
  const fonts = fontData
    ? [{ name: 'Noto Sans KR', data: fontData, style: 'normal' as const, weight: 700 as const }]
    : undefined;

  let badgeText = 'GENRANK × STEAM · CO-OP SEAT TICKET';
  let badgeBg = '#ECFDF5';
  let badgeFg = '#065F46';
  let titleText = hasKoFont ? '한 명만 사면 돼?' : 'One Copy Party?';
  let subtitleText = hasKoFont
    ? '오늘 밤 협동게임 소집기 · 친구 수만 누르면 좌석과 절약 금액을 계산합니다'
    : 'Check who buys, who joins free, and how many seats fit tonight.';
  let footLeft = loaded.ok ? `WEEK ${loaded.bundle.latestWeekStart}` : 'LIVE DATA';
  let footRight = 'Source: GenRank.com';
  let highlightBig = '';
  let highlightSub = '';

  if (loaded.ok && gameKey) {
    const game = loaded.bundle.games.find((g) => g.key === gameKey);
    if (game) {
      const badge = inviteLabel(game.inviteMode);
      badgeText = `${badge.text} · MAX ${game.maxPlayers}P`;
      badgeBg = badge.bg;
      badgeFg = badge.fg;
      titleText = hasKoFont ? `${game.displayNameKo} (${game.displayNameEn})` : game.displayNameEn;
      subtitleText = hasKoFont
        ? `8주 AI 추천 ${game.totalMentions8w}회 · 최근 주 ${game.latestWeekMentions}/6 채널 · 최대 ${game.maxPlayers}인`
        : `8w AI Mentions: ${game.totalMentions8w} · Latest: ${game.latestWeekMentions}/6 · Max ${game.maxPlayers}P`;
      highlightBig = game.steam.isFree ? 'FREE' : formatKrw(game.steam.priceKrw);
      highlightSub = game.steam.discountPercent > 0 ? `STEAM -${game.steam.discountPercent}%` : 'STEAM KRW';
      footLeft = `WEEK ${loaded.bundle.latestWeekStart} · ${game.genrankPrimarySlug}`;
    }
  } else if (loaded.ok && view === 'analysis') {
    const rep = loaded.bundle.omissionReport;
    const freePct = Math.round(rep.freeInviteOption.omittedRate * 100);
    const twoPct = Math.round(rep.twoPlayerLimit.omittedRate * 100);
    badgeText = `${rep.weeksCount}-WEEK AI OMISSION REPORT`;
    badgeBg = '#FFFBEB';
    badgeFg = '#92400E';
    titleText = hasKoFont ? 'AI가 협동게임 추천에서 빼먹은 조건' : 'What AI Omitted in Co-op Picks';
    subtitleText = hasKoFont
      ? `${rep.weekRange.from} ~ ${rep.weekRange.to} 실제 응답 ${rep.totalOkResponses}건 분석`
      : `${rep.weekRange.from} to ${rep.weekRange.to} · ${rep.totalOkResponses} live responses`;
    highlightBig = `${freePct}%`;
    highlightSub = hasKoFont ? `1명 구매 무료초대 누락 · 2인 제한 누락 ${twoPct}%` : `FREE INVITE OMITTED · 2P LIMIT ${twoPct}%`;
  } else if (loaded.ok) {
    const freePct = Math.round(loaded.bundle.omissionReport.freeInviteOption.omittedRate * 100);
    highlightBig = `${freePct}%`;
    highlightSub = hasKoFont
      ? '8주간 AI가 무료 초대 방식을 누락한 비율'
      : 'AI OMITTED 1-COPY FREE INVITE (8W)';
  }

  return new ImageResponse(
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

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '28px', width: '100%' }}>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', fontSize: 52, fontWeight: 700, lineHeight: 1.18 }}>
                {titleText}
              </div>
              <div style={{ display: 'flex', fontSize: 24, color: '#52525B', marginTop: '18px', lineHeight: 1.4 }}>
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
                  padding: '20px 26px',
                  backgroundColor: '#18181B',
                  color: '#F4F1EA',
                  borderRadius: '10px',
                  maxWidth: '280px',
                }}
              >
                <div style={{ display: 'flex', fontSize: 50, fontWeight: 700, lineHeight: 1 }}>
                  {highlightBig}
                </div>
                <div style={{ display: 'flex', fontSize: 15, marginTop: '10px', color: '#D4D4D8', textAlign: 'right', lineHeight: 1.35 }}>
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
}
