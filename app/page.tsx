import type { Metadata } from 'next';
import Link from 'next/link';
import { PartyLobbyClient } from '@/components/party/PartyLobbyClient';
import { computePartySizeCoverage8w } from '@/lib/engine/overpayment';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function extractFetchedDate(iso: string | undefined): string {
  if (!iso) return '최근 수집';
  return iso.slice(0, 10);
}

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const sp = await searchParams;
  const editionParam = firstParam(sp.edition) ?? null;
  const loaded = await loadEditionBundle(editionParam);
  if (!loaded.ok) {
    return {
      title: '데이터를 불러올 수 없습니다',
      robots: { index: false, follow: false },
    };
  }
  const { bundle } = loaded;
  const gameParam = firstParam(sp.game);
  const seatsParam = firstParam(sp.seats);
  const ownersParam = firstParam(sp.owners);

  if (gameParam && bundle.games.some((g) => g.key === gameParam)) {
    const ogParams = new URLSearchParams();
    ogParams.set('game', gameParam);
    if (seatsParam && /^[2-6]$/.test(seatsParam)) ogParams.set('seats', seatsParam);
    if (ownersParam && /^[01]{1,6}$/.test(ownersParam)) ogParams.set('owners', ownersParam);
    if (editionParam) ogParams.set('edition', editionParam);
    const g = bundle.games.find((x) => x.key === gameParam)!;
    return {
      title: `${g.displayNameKo} (${seatsParam ?? 4}인) — 한 명만 사면 돼?`,
      description: `${bundle.latestWeekStart}주 GenRank AI 추천 × Steam 공개 가격 기준 ${seatsParam ?? 4}인 좌석 배정 및 1/N 정산 티켓`,
      alternates: { canonical: '/' },
      robots: { index: false, follow: true },
      openGraph: {
        images: [{ url: `/api/og?${ogParams.toString()}`, width: 1200, height: 630 }],
      },
    };
  }

  return {
    title: '한 명만 사면 돼? — AI가 추천한 게임에 친구 넷을 앉혀봤다',
    description: `${bundle.latestWeekStart}주 GenRank.com AI 6곳의 첫 등장 협동게임에 친구 인원을 앉혀보고, 같은 답변 안의 1명 구매 대안과 실시간 탑승·1/N 정산 티켓을 발급합니다.`,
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
  const coverage = computePartySizeCoverage8w(bundle.games);
  const twoCov = coverage.find((r) => r.partySize === 2);
  const fourCov = coverage.find((r) => r.partySize === 4);
  const fiveCov = coverage.find((r) => r.partySize === 5);
  const steamFetchedDate = extractFetchedDate(bundle.games[0]?.steam.fetchedAt);

  const gameParam = firstParam(sp.game);
  const seatsParam = firstParam(sp.seats);
  const rawOwners = firstParam(sp.owners);
  const hasShareParams = Boolean(gameParam || seatsParam || rawOwners);

  const initialGameKey = gameParam ?? 'overcooked-2';
  const rawSeats = Number(seatsParam);
  const initialSeats = Number.isInteger(rawSeats) && rawSeats >= 2 && rawSeats <= 6 ? rawSeats : 4;
  const initialOwnersMask = rawOwners && /^[01]{1,6}$/.test(rawOwners) ? rawOwners : undefined;
  const initialLowSpec = firstParam(sp.lowspec) === '1';

  return (
    <div className="space-y-5">
      <PartyLobbyClient
        games={bundle.games}
        latestWeekResponses={bundle.latestWeekResponses}
        primaryQuestionSlug={bundle.primaryQuestionSlug}
        latestWeekStart={bundle.latestWeekStart}
        steamFetchedDate={steamFetchedDate}
        editionRev={bundle.editionRev}
        initialGameKey={initialGameKey}
        initialSeats={initialSeats}
        initialOwnersMask={initialOwnersMask}
        initialLowSpec={initialLowSpec}
        initialHasShareParams={hasShareParams}
      />

      {/* SSR-visible 8-Week Party-Size Coverage Discovery */}
      <section className="ticket-frame p-4 sm:p-5" aria-label="인원별 1카피 가능 비율 요약">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-xl text-[var(--ink)]">
              인원이 한 명씩 늘 때마다 1명 구매로 놀 수 있는 게임이 급감합니다
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {bundle.omissionReport.weekRange.from} ~ {bundle.omissionReport.weekRange.to} GenRank 8주 언급 합계(
              <span className="font-mono-num">{twoCov?.totalMentions8w ?? 0}회</span>, 23종 매핑 기준 · 전원 미보유 · 1+1 선물 포함)
            </p>
          </div>
          <Link
            href="/analysis"
            className="rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            8주 상세 분석 →
          </Link>
        </div>

        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3">
          <div className="badge-ok rounded-lg p-3.5">
            <p className="text-[11px] font-bold">2명일 때 (1회 구매 가능)</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {twoCov?.sharePercent ?? 0}%
            </p>
            <p className="font-mono-num mt-1 text-[11px] text-[var(--ink-muted)]">
              {twoCov?.oneCopyGameCount ?? 0}종 · {twoCov?.oneCopyMentions8w ?? 0}/{twoCov?.totalMentions8w ?? 0}회 언급
            </p>
          </div>

          <div className="badge-warn rounded-lg p-3.5">
            <p className="text-[11px] font-bold">4명일 때 (1회 구매 가능)</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {fourCov?.sharePercent ?? 0}%
            </p>
            <p className="font-mono-num mt-1 text-[11px] text-[var(--ink-muted)]">
              {fourCov?.oneCopyGameCount ?? 0}종 · {fourCov?.oneCopyMentions8w ?? 0}/{fourCov?.totalMentions8w ?? 0}회 언급
            </p>
          </div>

          <div className="badge-stop rounded-lg p-3.5">
            <p className="text-[11px] font-bold">5명 이상일 때 (1회 구매 가능)</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {fiveCov?.sharePercent ?? 0}%
            </p>
            <p className="font-mono-num mt-1 text-[11px] text-[var(--ink-muted)]">
              {fiveCov?.oneCopyGameCount ?? 0}종 · 무료 게임 {fiveCov?.freeGameCount ?? 0}종만 즉시 합류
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
          <span className="ml-auto font-mono-num">
            Steam 가격 수집일: {steamFetchedDate}
          </span>
        </div>
      </section>
    </div>
  );
}
