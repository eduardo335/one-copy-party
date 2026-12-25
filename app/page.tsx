import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { PartyLobbyClient } from '@/components/party/PartyLobbyClient';
import { computeOverpaymentReport } from '@/lib/engine/overpayment';
import { formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const sp = await searchParams;
  const loaded = await loadEditionBundle(firstParam(sp.edition) ?? null);
  if (!loaded.ok) {
    return {
      title: '데이터를 불러올 수 없습니다',
      robots: { index: false, follow: false },
    };
  }
  const { bundle } = loaded;
  const overpay = computeOverpaymentReport(bundle.games, bundle.omissionReport);
  return {
    title: '한 명만 사면 돼? — 1/N 협동게임 공구 티켓',
    description: `${bundle.latestWeekStart}주 GenRank.com 실제 AI 추천 23종과 Steam 실시간 원화 가격 결합. 무료 초대 누락 추천대로 전원 구매 시 파티당 평균 ${formatKrw(overpay.averageOverpayPerOmissionKrw)} 과지출 위험을 1/N 공구 티켓으로 막아줍니다.`,
    alternates: { canonical: '/' },
    openGraph: {
      images: [{ url: '/api/og', width: 1200, height: 630 }],
    },
  };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const sp = await searchParams;
  const editionParam = firstParam(sp.edition) ?? null;
  const loaded = await loadEditionBundle(editionParam);

  if (!loaded.ok) {
    return (
      <section className="ticket-frame space-y-2 p-5 text-sm">
        <h1 className="font-bold text-[var(--stop-fg)]">측정 데이터를 불러오지 못했습니다</h1>
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">{loaded.message}</p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-2 text-xs font-bold text-[var(--accent-invert-fg)]"
          >
            최신 에디션으로 다시 시도
          </Link>
        </div>
      </section>
    );
  }

  const { bundle } = loaded;
  const rep = bundle.omissionReport;
  const overpay = computeOverpaymentReport(bundle.games, rep);
  const freePct = Math.round(rep.freeInviteOption.omittedRate * 100);
  const twoPct = Math.round(rep.twoPlayerLimit.omittedRate * 100);

  const initialGameKey = firstParam(sp.game) ?? 'overcooked-2';
  const rawSeats = Number(firstParam(sp.seats));
  const initialSeats = Number.isInteger(rawSeats) && rawSeats >= 2 && rawSeats <= 6 ? rawSeats : 4;
  const rawOwners = firstParam(sp.owners);
  const initialOwnersMask = rawOwners && /^[01]{1,6}$/.test(rawOwners) ? rawOwners : undefined;
  const initialLowSpec = firstParam(sp.lowspec) === '1';

  return (
    <div className="space-y-5">
      <section className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-num text-[10px] text-[var(--ink-muted)] sm:text-[11px]">
          <span className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-1.5 py-0.5 font-bold text-[var(--ink)]">
            {bundle.latestWeekStart}주
          </span>
          <a
            href={bundle.genrankCategoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-[var(--ink)] underline underline-offset-2"
          >
            {bundle.categoryNameKo}
            <ExternalIcon className="h-2.5 w-2.5" />
          </a>
          <span>· Steam KRW · 1/N 정산</span>
        </div>
        <h1 className="text-sm font-bold leading-snug text-[var(--ink)] sm:text-base">
          1명만 사서 전원 탑승하는 1/N 공구 티켓과 절약 금액을 즉시 발급합니다.
        </h1>
      </section>

      <PartyLobbyClient
        games={bundle.games}
        cheapestDeals={overpay.cheapestOneCopyDeals.slice(0, 6)}
        latestWeekStart={bundle.latestWeekStart}
        editionRev={bundle.editionRev}
        initialGameKey={initialGameKey}
        initialSeats={initialSeats}
        initialOwnersMask={initialOwnersMask}
        initialLowSpec={initialLowSpec}
      />

      {/* SSR-visible 8-Week KRW Overpayment Discovery Strip */}
      <section className="ticket-frame p-4 sm:p-5" aria-label="8주 AI 과지출 실측 요약">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-xl text-[var(--ink)]">
              AI 추천 그대로 각자 결제했다면 얼마나 손해일까?
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {rep.weekRange.from} ~ {rep.weekRange.to} 실제 응답 {rep.totalOkResponses}건(
              <a
                href={bundle.primaryQuestionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--ink)] underline underline-offset-2"
              >
                GenRank 질문 원페이지 ↗
              </a>
              ) × Steam 실시간 원화 가격 환산
            </p>
          </div>
          <Link
            href="/analysis"
            className="rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            게임별 과지출 표 →
          </Link>
        </div>

        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3">
          <div className="badge-warn rounded-lg p-3.5">
            <p className="text-[11px] font-bold">누락 1건당 평균 과지출</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {formatKrw(overpay.averageOverpayPerOmissionKrw)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              무료 초대 누락 {freePct}% ({rep.freeInviteOption.omittedResponses}/{rep.freeInviteOption.eligibleResponses}건)
            </p>
          </div>

          <div className="badge-stop rounded-lg p-3.5">
            <p className="text-[11px] font-bold">8주 누적 과지출 위험액</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {formatKrw(overpay.cumulativeOverpayKrw)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              누락 추천 1건당 1팀이 전원 개별 구매 시 가정
            </p>
          </div>

          <div className="badge-ok rounded-lg p-3.5">
            <p className="text-[11px] font-bold">1/N 공구 최저 단가</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {overpay.cheapestOneCopyDeals[0]
                ? `${formatKrw(overpay.cheapestOneCopyDeals[0].perPersonKrw)}/인`
                : '-'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              {overpay.cheapestOneCopyDeals[0]?.gameNameKo} · 2인 제한 누락 {twoPct}%
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-[var(--line-soft)] pt-3 text-[11px] text-[var(--ink-muted)]">
          <span className="font-bold text-[var(--ink)]">
            저사양 노트북 질문 교차 ({bundle.lowSpecSummary.matchedGameKeys.length}종):
          </span>
          {bundle.lowSpecSummary.matchedGameKeys.map((k) => {
            const g = bundle.games.find((x) => x.key === k);
            if (!g) return null;
            return (
              <Link
                key={g.key}
                href={`/games/${g.key}`}
                className="font-semibold text-[var(--ok-fg)] underline underline-offset-2"
              >
                {g.displayNameKo}
              </Link>
            );
          })}
          <a
            href={bundle.lowSpecQuestionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto font-semibold text-[var(--ink)] underline underline-offset-2"
          >
            저사양 질문 원페이지 ↗
          </a>
        </div>
      </section>
    </div>
  );
}
