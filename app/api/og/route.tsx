import { ImageResponse } from 'next/og';
import { NextRequest } from 'next/server';
import { computeOverpaymentReport } from '@/lib/engine/overpayment';
import { formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const runtime = 'nodejs';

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

  let badgeText = '1/N CO-OP TICKET · GENRANK × STEAM';
  let badgeBg = '#ECFDF5';
  let badgeFg = '#065F46';
  let titleText = hasKoFont ? '한 명만 사면 돼?' : 'One Copy Party?';
  let subtitleText = hasKoFont
    ? '1/N 더치페이 공구 티켓 · Steam 실시간 원화 · Gamepad 감지'
    : '1/N Dutch-pay ticket, Steam KRW pricing, live Gamepad check.';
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
      titleText = hasKoFont ? game.displayNameKo : game.displayNameEn;
      const targetP =
        game.inviteMode === 'GIFT_COPY_BUNDLE'
          ? 2
          : Math.max(2, game.maxRemotePlayPlayers ?? game.maxPlayers);
      const perPerson = game.steam.isFree ? 0 : Math.ceil(game.steam.priceKrw / targetP);
      subtitleText = hasKoFont
        ? `Steam ${game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)} · 8주 AI ${game.totalMentions8w}회 · 최대 ${game.maxPlayers}인`
        : `8w AI Mentions: ${game.totalMentions8w} · Max ${game.maxPlayers}P`;
      highlightBig =
        game.inviteMode === 'EACH_MUST_OWN'
          ? formatKrw(game.steam.priceKrw)
          : game.steam.isFree
          ? 'FREE'
          : `${formatKrw(perPerson)}`;
      highlightSub =
        game.inviteMode === 'EACH_MUST_OWN'
          ? 'EACH COPY'
          : game.steam.isFree
          ? 'ALL FREE'
          : hasKoFont
          ? `${targetP}인 1/N 인당 단가`
          : `PER PLAYER (${targetP}P)`;
      footLeft = `WEEK ${loaded.bundle.latestWeekStart} · ${game.genrankPrimarySlug}`;
    }
  } else if (loaded.ok) {
    const rep = loaded.bundle.omissionReport;
    const overpay = computeOverpaymentReport(loaded.bundle.games, rep);
    if (view === 'analysis') {
      badgeText = `${rep.weeksCount}-WEEK KRW OVERPAYMENT REPORT`;
      badgeBg = '#FFFBEB';
      badgeFg = '#92400E';
      titleText = hasKoFont ? 'AI 추천대로 샀을 때 과지출액' : 'Overpayment From AI Omissions';
      subtitleText = hasKoFont
        ? `${rep.weekRange.from} ~ ${rep.weekRange.to} · 응답 ${rep.totalOkResponses}건 × Steam 실시간 KRW`
        : `${rep.weekRange.from} to ${rep.weekRange.to} · ${rep.totalOkResponses} responses`;
      highlightBig = formatKrw(overpay.averageOverpayPerOmissionKrw);
      highlightSub = hasKoFont ? '누락 1건당 평균 과지출' : 'AVG OVERPAY / PARTY';
    } else {
      const deal = overpay.cheapestOneCopyDeals[0];
      highlightBig = deal ? formatKrw(deal.perPersonKrw) : `${Math.round(rep.freeInviteOption.omittedRate * 100)}%`;
      highlightSub = deal
        ? hasKoFont
          ? `최저 1/N 인당 (${deal.gameNameKo})`
          : 'LOWEST 1/N PER PLAYER'
        : hasKoFont
        ? '무료 초대 누락률'
        : 'FREE INVITE OMITTED';
    }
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
                  maxWidth: '300px',
                }}
              >
                <div style={{ display: 'flex', fontSize: 48, fontWeight: 700, lineHeight: 1 }}>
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
