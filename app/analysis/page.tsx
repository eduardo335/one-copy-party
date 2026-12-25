import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { computeOverpaymentReport } from '@/lib/engine/overpayment';
import { formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return { title: '리포트 오류', robots: { index: false, follow: false } };
  }
  const rep = loaded.bundle.omissionReport;
  const overpay = computeOverpaymentReport(loaded.bundle.games, rep);
  return {
    title: '8주 AI 협동게임 과지출 & 누락 리포트',
    description: `${rep.weekRange.from} ~ ${rep.weekRange.to} GenRank.com 실제 응답 ${rep.totalOkResponses}건 × Steam 실시간 KRW 가격 분석: 파티당 평균 ${formatKrw(overpay.averageOverpayPerOmissionKrw)}, 8주 누적 ${formatKrw(overpay.cumulativeOverpayKrw)} 과지출 위험.`,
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
        <h1 className="font-bold text-[var(--stop-fg)]">리포트를 불러오지 못했습니다</h1>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">{loaded.message}</p>
      </section>
    );
  }

  const { bundle } = loaded;
  const rep = bundle.omissionReport;
  const overpay = computeOverpaymentReport(bundle.games, rep);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <Link href="/" className="font-bold text-[var(--ink)] underline underline-offset-2">
          ← 1/N 공구 티켓으로 돌아가기
        </Link>
        <span className="font-mono-num">
          {rep.weekRange.from} ~ {rep.weekRange.to} ({rep.weeksCount}주 · {rep.totalOkResponses}건)
        </span>
      </div>

      <section className="ticket-frame p-4 sm:p-5">
        <h1 className="font-display text-2xl text-[var(--ink)]">
          AI 추천 그대로 각자 샀을 때 날리는 과지출 ({rep.weeksCount}주 실측)
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          출처:{' '}
          <a
            href={bundle.primaryQuestionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-[var(--ink)] underline underline-offset-2"
          >
            GenRank.com &ldquo;{bundle.primaryQuestionText}&rdquo; ↗
          </a>{' '}
          × Steam Store KRW 실시간 가격. 각 게임 이름 주변 문맥(앞 80자 ~ 뒤 260자)만 분석해 누락 건수를 뽑고, 누락 추천 1건당 1팀이 전원 개별 구매했을 때 발생하는 불필요 추가 결제액을 계산했습니다.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="badge-warn rounded-lg p-3.5">
            <p className="text-xs font-bold">누락 1건당 평균 과지출</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {formatKrw(overpay.averageOverpayPerOmissionKrw)}
            </p>
            <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
              무료 초대 누락 {Math.round(rep.freeInviteOption.omittedRate * 100)}% ({rep.freeInviteOption.omittedResponses}/{rep.freeInviteOption.eligibleResponses})
            </p>
          </div>

          <div className="badge-stop rounded-lg p-3.5">
            <p className="text-xs font-bold">8주 누적 과지출 위험액</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {formatKrw(overpay.cumulativeOverpayKrw)}
            </p>
            <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
              총 {overpay.totalOmittedMentions}회 게임별 누락 기준
            </p>
          </div>

          <div className="badge-neutral rounded-lg p-3.5">
            <p className="text-xs font-bold">2인 전용 정원 제한 누락</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {Math.round(rep.twoPlayerLimit.omittedRate * 100)}%
            </p>
            <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {rep.twoPlayerLimit.omittedResponses} / {rep.twoPlayerLimit.eligibleResponses}건
            </p>
          </div>
        </div>
      </section>

      {/* Economic Overpayment Breakdown Table */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[var(--ink)]">게임별 AI 과지출 추산 & 1/N 공구 단가</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line-soft)] text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-semibold">게임</th>
                <th className="py-2 pr-3 font-semibold">누락/언급</th>
                <th className="py-2 pr-3 font-semibold">Steam 현재가</th>
                <th className="py-2 pr-3 font-semibold">파티당 과지출</th>
                <th className="py-2 pr-3 font-semibold">8주 누적</th>
                <th className="py-2 pr-3 font-semibold">1/N 인당</th>
                <th className="py-2 font-semibold">원본</th>
              </tr>
            </thead>
            <tbody>
              {overpay.byGame.map((row) => (
                <tr key={row.gameKey} className="border-b border-[var(--line-soft)]/50">
                  <td className="py-2 pr-3 font-bold text-[var(--ink)]">
                    <Link href={`/games/${row.gameKey}`} className="underline underline-offset-2">
                      {row.gameNameKo}
                    </Link>
                  </td>
                  <td className="font-mono-num py-2 pr-3 text-[var(--ink-muted)]">
                    {row.omittedMentions}/{row.totalMentions}
                  </td>
                  <td className="font-mono-num py-2 pr-3">{formatKrw(row.priceKrw)}</td>
                  <td className="font-mono-num py-2 pr-3 font-semibold text-[var(--warn-fg)]">
                    +{formatKrw(row.overpayPerPartyKrw)}
                  </td>
                  <td className="font-mono-num py-2 pr-3 font-bold text-[var(--stop-fg)]">
                    {formatKrw(row.cumulativeOverpayKrw)}
                  </td>
                  <td className="font-mono-num py-2 pr-3 font-bold text-[var(--ok-fg)]">
                    {formatKrw(row.perPersonOneCopyKrw)}
                  </td>
                  <td className="py-2">
                    <a
                      href={row.genrankUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-[var(--ink)] underline underline-offset-2"
                    >
                      GenRank
                      <ExternalIcon className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Evidence Samples */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[var(--ink)]">실제 누락 응답 발췌 (최신 주 우선)</h2>
        <div className="mt-3 space-y-2.5">
          {rep.freeInviteOption.samples.map((sample, idx) => (
            <article key={`${sample.weekStart}-${sample.modelId}-${idx}`} className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[var(--ink)]">
                  {sample.modelName} · {sample.gameNames.join(', ')}
                </span>
                <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">{sample.weekStart}주</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-[var(--ink)]">{sample.excerpt}</p>
              <a
                href={sample.genrankQuestionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--ink)] underline underline-offset-2"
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
