import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { PartyLobbyClient } from '@/components/party/PartyLobbyClient';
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
  const freePct = Math.round(bundle.omissionReport.freeInviteOption.omittedRate * 100);
  return {
    title: '한 명만 사면 돼? — 오늘 밤 협동게임 소집기',
    description: `${bundle.latestWeekStart}주 GenRank.com 실제 AI 추천 협동게임 23종과 Steam 실시간 원화 가격을 결합해 1명 구매로 전원 탑승하는 좌석과 절약 금액을 배정합니다. (8주간 무료 초대 안내 누락률 ${freePct}%)`,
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
        <h1 className="font-bold text-[#9F1239]">측정 데이터를 불러오지 못했습니다</h1>
        <p className="text-xs leading-relaxed text-[#52525B]">{loaded.message}</p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex rounded border-[1.5px] border-[#18181B] bg-[#18181B] px-3 py-2 text-xs font-bold text-white"
          >
            최신 에디션으로 다시 시도
          </Link>
        </div>
      </section>
    );
  }

  const { bundle } = loaded;
  const rep = bundle.omissionReport;
  const freePct = Math.round(rep.freeInviteOption.omittedRate * 100);
  const twoPct = Math.round(rep.twoPlayerLimit.omittedRate * 100);

  const initialGameKey = firstParam(sp.game) ?? 'overcooked-2';
  const rawSeats = Number(firstParam(sp.seats));
  const initialSeats = Number.isInteger(rawSeats) && rawSeats >= 2 && rawSeats <= 6 ? rawSeats : 4;
  const rawOwners = firstParam(sp.owners);
  const initialOwnersMask = rawOwners && /^[01]{1,6}$/.test(rawOwners) ? rawOwners : undefined;
  const initialLowSpec = firstParam(sp.lowspec) === '1';

  return (
    <div className="space-y-6">
      <section className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num text-[#52525B]">
          <span className="rounded border border-[#18181B]/25 bg-white px-2 py-0.5 font-bold text-[#18181B]">
            측정 주 {bundle.latestWeekStart}
          </span>
          <a
            href={bundle.genrankCategoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-[#18181B] underline underline-offset-2"
          >
            {bundle.categoryNameKo}
            <ExternalIcon className="h-3 w-3" />
          </a>
          <span>· Steam KRW 실시간 가격 연동</span>
        </div>
        <h1 className="text-base font-bold leading-snug text-[#18181B] sm:text-lg">
          금요일 밤 친구 수만 누르면, 1명만 사서 전원 탑승하는 협동게임 좌석과 절약 금액을 배정합니다.
        </h1>
      </section>

      <PartyLobbyClient
        games={bundle.games}
        latestWeekStart={bundle.latestWeekStart}
        editionRev={bundle.editionRev}
        initialGameKey={initialGameKey}
        initialSeats={initialSeats}
        initialOwnersMask={initialOwnersMask}
        initialLowSpec={initialLowSpec}
      />

      {/* SSR-visible 8-week AI omission discovery strip + direct GenRank links */}
      <section className="ticket-frame p-4 sm:p-5" aria-label="8주 AI 원문 누락 분석 요약">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-xl text-[#18181B]">
              8주 실제 응답에서 확인한 누락 ({rep.weekRange.from} ~ {rep.weekRange.to})
            </h2>
            <p className="mt-0.5 text-xs text-[#52525B]">
              총 {rep.totalOkResponses}건의{' '}
              <a
                href={bundle.primaryQuestionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#18181B] underline underline-offset-2"
              >
                GenRank &ldquo;{bundle.primaryQuestionText}&rdquo; 원페이지 ↗
              </a>{' '}
              응답을 게임별 근접 문맥으로 분석한 결과입니다.
            </p>
          </div>
          <Link
            href="/analysis"
            className="rounded border-[1.5px] border-[#18181B] bg-white px-3 py-1.5 text-xs font-bold text-[#18181B] hover:bg-[#F4F1EA]"
          >
            전체 리포트 보기 →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded border border-[#D97706]/50 bg-[#FFFBEB] p-3.5">
            <p className="text-xs font-bold text-[#92400E]">1명 구매 무료 초대 안내 누락</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[#18181B]">
              {freePct}%
              <span className="ml-2 text-xs font-semibold text-[#52525B]">
                ({rep.freeInviteOption.omittedResponses}/{rep.freeInviteOption.eligibleResponses}건)
              </span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              Friend’s Pass나 Remote Play Together 지원 게임을 추천하면서, 해당 게임 설명 근처에 무료 초대 옵션을 적지 않은 비율입니다.
            </p>
          </div>

          <div className="rounded border border-[#E11D48]/40 bg-[#FFF1F2] p-3.5">
            <p className="text-xs font-bold text-[#9F1239]">2인 전용 인원 제한 안내 누락</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[#18181B]">
              {twoPct}%
              <span className="ml-2 text-xs font-semibold text-[#52525B]">
                ({rep.twoPlayerLimit.omittedResponses}/{rep.twoPlayerLimit.eligibleResponses}건)
              </span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              잇 테이크 투·스플릿 픽션·포털 2 등 2인 전용 게임을 추천하면서, 해당 게임 설명 근처에 인원 제한을 적지 않은 비율입니다.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-[#A1A1AA] pt-3 text-[11px] text-[#52525B]">
          <span className="font-bold text-[#18181B]">
            저사양 노트북 질문 교차 ({bundle.lowSpecSummary.matchedGameKeys.length}종):
          </span>
          {bundle.lowSpecSummary.matchedGameKeys.map((k) => {
            const g = bundle.games.find((x) => x.key === k);
            if (!g) return null;
            return (
              <Link
                key={g.key}
                href={`/games/${g.key}`}
                className="font-semibold text-[#065F46] underline underline-offset-2"
              >
                {g.displayNameKo}
              </Link>
            );
          })}
          <a
            href={bundle.lowSpecQuestionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto font-semibold text-[#18181B] underline underline-offset-2"
          >
            저사양 질문 원페이지 ↗
          </a>
        </div>
      </section>
    </div>
  );
}
