import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return { title: '리포트 오류', robots: { index: false, follow: false } };
  }
  const rep = loaded.bundle.omissionReport;
  const freePct = Math.round(rep.freeInviteOption.omittedRate * 100);
  return {
    title: '8주 AI 협동게임 누락 리포트',
    description: `${rep.weekRange.from} ~ ${rep.weekRange.to} GenRank.com 실제 응답 ${rep.totalOkResponses}건 분석: 무료 초대 옵션 누락 ${freePct}%, 2인 제한 누락 ${Math.round(rep.twoPlayerLimit.omittedRate * 100)}%.`,
    alternates: { canonical: '/analysis' },
    openGraph: {
      images: [{ url: '/api/og?view=analysis', width: 1200, height: 630 }],
    },
  };
}

export default async function AnalysisPage() {
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return (
      <section className="ticket-frame p-5 text-sm">
        <h1 className="font-bold text-[#9F1239]">리포트를 불러오지 못했습니다</h1>
        <p className="mt-1 text-xs text-[#52525B]">{loaded.message}</p>
      </section>
    );
  }

  const { bundle } = loaded;
  const rep = bundle.omissionReport;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B]">
        <Link href="/" className="font-bold text-[#18181B] underline underline-offset-2">
          ← 소집 테이블로 돌아가기
        </Link>
        <span className="font-mono-num">
          {rep.weekRange.from} ~ {rep.weekRange.to} ({rep.weeksCount}주 · {rep.totalOkResponses}건)
        </span>
      </div>

      <section className="ticket-frame p-4 sm:p-5">
        <h1 className="font-display text-2xl text-[#18181B]">
          AI가 협동게임 추천에서 빼먹은 조건 ({rep.weeksCount}주 실측)
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
          출처:{' '}
          <a
            href={bundle.primaryQuestionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-[#18181B] underline underline-offset-2"
          >
            GenRank.com &ldquo;{bundle.primaryQuestionText}&rdquo; ↗
          </a>
          . 다른 게임에 적힌 설명이 누락을 가리지 않도록, 각 게임 이름 주변 문맥(앞 80자 ~ 뒤 260자)만 잘라 규칙 기반으로 집계했습니다.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded border border-[#D97706]/50 bg-[#FFFBEB] p-4">
            <p className="text-xs font-bold text-[#92400E]">1명 구매 무료 초대 옵션 누락</p>
            <p className="font-mono-num mt-1 text-3xl font-bold text-[#18181B]">
              {Math.round(rep.freeInviteOption.omittedRate * 100)}%
            </p>
            <p className="font-mono-num mt-0.5 text-xs text-[#52525B]">
              {rep.freeInviteOption.omittedResponses} / {rep.freeInviteOption.eligibleResponses}건
            </p>
          </div>

          <div className="rounded border border-[#E11D48]/40 bg-[#FFF1F2] p-4">
            <p className="text-xs font-bold text-[#9F1239]">2인 전용 정원 제한 누락</p>
            <p className="font-mono-num mt-1 text-3xl font-bold text-[#18181B]">
              {Math.round(rep.twoPlayerLimit.omittedRate * 100)}%
            </p>
            <p className="font-mono-num mt-0.5 text-xs text-[#52525B]">
              {rep.twoPlayerLimit.omittedResponses} / {rep.twoPlayerLimit.eligibleResponses}건
            </p>
          </div>
        </div>
      </section>

      {/* Per-game breakdown */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[#18181B]">게임별 무료 초대 안내 누락률</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#18181B]/25 text-[#52525B]">
                <th className="py-2 pr-3 font-semibold">게임</th>
                <th className="py-2 pr-3 font-semibold">누락 / 언급</th>
                <th className="py-2 pr-3 font-semibold">누락률</th>
                <th className="py-2 font-semibold">원본</th>
              </tr>
            </thead>
            <tbody>
              {rep.freeInviteOption.byGame.map((row) => {
                const game = bundle.games.find((g) => g.key === row.gameKey);
                return (
                  <tr key={row.gameKey} className="border-b border-[#18181B]/10">
                    <td className="py-2 pr-3 font-bold text-[#18181B]">
                      <Link href={`/games/${row.gameKey}`} className="underline underline-offset-2">
                        {row.gameNameKo}
                      </Link>
                    </td>
                    <td className="font-mono-num py-2 pr-3">
                      {row.omitted} / {row.mentions}
                    </td>
                    <td className="font-mono-num py-2 pr-3 font-bold text-[#92400E]">
                      {Math.round(row.omittedRate * 100)}%
                    </td>
                    <td className="py-2">
                      {game && (
                        <a
                          href={game.genrankUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#18181B] underline underline-offset-2"
                        >
                          GenRank
                          <ExternalIcon className="h-3 w-3" />
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Evidence Samples */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[#18181B]">실제 누락 응답 발췌 (최신 주 우선)</h2>
        <div className="mt-3 space-y-2.5">
          {rep.freeInviteOption.samples.map((sample, idx) => (
            <article key={`${sample.weekStart}-${sample.modelId}-${idx}`} className="rounded border border-[#18181B]/20 bg-[#FAF9F6] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#18181B]">
                  {sample.modelName} · {sample.gameNames.join(', ')}
                </span>
                <span className="font-mono-num text-[11px] text-[#52525B]">{sample.weekStart}주</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-[#3F3F46]">{sample.excerpt}</p>
              <a
                href={sample.genrankQuestionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#18181B] underline underline-offset-2"
              >
                GenRank 질문 원페이지에서 확인
                <ExternalIcon className="h-2.5 w-2.5" />
              </a>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
