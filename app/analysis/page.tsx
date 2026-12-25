import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { computeOverpaymentReport, computePartySizeCoverage8w } from '@/lib/engine/overpayment';
import { formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';

export const dynamic = 'force-dynamic';

function extractFetchedDate(iso: string | undefined): string {
  if (!iso) return '최근 수집';
  return iso.slice(0, 10);
}

export async function generateMetadata(): Promise<Metadata> {
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return { title: '리포트 오류', robots: { index: false, follow: false } };
  }
  const rep = loaded.bundle.omissionReport;
  const cov = computePartySizeCoverage8w(loaded.bundle.games);
  const twoPct = cov.find((r) => r.partySize === 2)?.sharePercent ?? 0;
  const fourPct = cov.find((r) => r.partySize === 4)?.sharePercent ?? 0;
  return {
    title: '8주 AI 협동게임 인원별 1카피 생존율 & 조건 분석',
    description: `${rep.weekRange.from} ~ ${rep.weekRange.to} GenRank.com 실제 응답 ${rep.totalOkResponses}건 분석: 유료 1회 구매로 전원 참여 가능한 언급 비율이 2인 ${twoPct}% → 4인 ${fourPct}%로 감소합니다.`,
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
  const coverage = computePartySizeCoverage8w(bundle.games);
  const steamFetchedDate = extractFetchedDate(bundle.games[0]?.steam.fetchedAt);
  const freeRespPct = Math.round(rep.freeInviteOption.omittedRate * 100);
  const freeMentionPct = Math.round(
    (rep.freeInviteOption.mentionOmittedRate ??
      (rep.freeInviteOption.byGame.reduce((a, b) => a + b.mentions, 0) > 0
        ? rep.freeInviteOption.byGame.reduce((a, b) => a + b.omitted, 0) /
          rep.freeInviteOption.byGame.reduce((a, b) => a + b.mentions, 0)
        : 0)) * 100
  );
  const freeTotalMentions =
    rep.freeInviteOption.totalMentions ??
    rep.freeInviteOption.byGame.reduce((a, b) => a + b.mentions, 0);
  const freeOmittedMentions =
    rep.freeInviteOption.omittedMentions ??
    rep.freeInviteOption.byGame.reduce((a, b) => a + b.omitted, 0);
  const gameByKey = new Map(bundle.games.map((g) => [g.key, g]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <Link href="/" className="font-bold text-[var(--ink)] underline underline-offset-2">
          ← AI 좌석 재배정 · 티켓으로 돌아가기
        </Link>
        <span className="font-mono-num">
          {rep.weekRange.from} ~ {rep.weekRange.to} ({rep.weeksCount}주 · 응답 {rep.totalOkResponses}건)
        </span>
      </div>

      {/* Section 1: Party Size Coverage (Primary Verified Discovery) */}
      <section className="ticket-frame p-4 sm:p-5">
        <h1 className="font-display text-2xl text-[var(--ink)]">
          AI가 추천한 게임, 우리 인원으로 한 장만 사서 놀 수 있을까?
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
          ({rep.weekRange.from} ~ {rep.weekRange.to} · 23종 매핑 기준). 전원 미보유·유료 1개 구매(1+1 선물 포함)·기기 조건 충족 가정입니다.
        </p>

        {/* Mobile cards */}
        <div className="mt-3 space-y-2 md:hidden">
          {coverage.map((row) => (
            <div
              key={row.partySize}
              className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-muted)] p-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[var(--ink)]">{row.partySize}명 파티</span>
                <span
                  className={`rounded px-2 py-0.5 font-mono-num text-xs font-bold ${
                    row.sharePercent >= 40
                      ? 'badge-ok'
                      : row.sharePercent > 0
                      ? 'badge-warn'
                      : 'badge-stop'
                  }`}
                >
                  {row.sharePercent}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--line-soft)]">
                <div
                  className="h-full rounded-full bg-[var(--ok-line)]"
                  style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                />
              </div>
              <p className="font-mono-num mt-1.5 text-[11px] text-[var(--ink-muted)]">
                유료 1카피 {row.oneCopyGameCount}종 · 무료 {row.freeGameCount}종 · 8주 언급 {row.oneCopyMentions8w}/{row.totalMentions8w}회
              </p>
            </div>
          ))}
        </div>

        {/* Desktop table */}
        <div className="mt-3 hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line-soft)] text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-semibold">파티 인원</th>
                <th className="py-2 pr-3 font-semibold">유료 1카피 가능 게임</th>
                <th className="py-2 pr-3 font-semibold">무료 합류 게임</th>
                <th className="py-2 pr-3 font-semibold">8주 언급 합계</th>
                <th className="py-2 font-semibold">전체 언급 대비 비율</th>
              </tr>
            </thead>
            <tbody>
              {coverage.map((row) => (
                <tr key={row.partySize} className="border-b border-[var(--line-soft)]/50">
                  <td className="font-mono-num py-2.5 pr-3 font-bold text-[var(--ink)]">{row.partySize}명</td>
                  <td className="font-mono-num py-2.5 pr-3">{row.oneCopyGameCount}종</td>
                  <td className="font-mono-num py-2.5 pr-3">{row.freeGameCount}종</td>
                  <td className="font-mono-num py-2.5 pr-3 text-[var(--ink-muted)]">
                    {row.oneCopyMentions8w} / {row.totalMentions8w}회
                  </td>
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-28 overflow-hidden rounded-full bg-[var(--line-soft)]">
                        <div
                          className="h-full rounded-full bg-[var(--ok-line)]"
                          style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                        />
                      </div>
                      <span className="font-mono-num font-bold text-[var(--ink)]">{row.sharePercent}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Transparent Purchase-Condition Analysis (Separated Denominators) */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[var(--ink)]">
          8주 AI 응답의 구매 조건 안내 분석 (분모 분리 기준)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
          원 질문에는 인원·예산 조건이 없으므로 안내 미검출이 AI의 오류를 뜻하지 않습니다. 게임별 무료 초대 관련 표현의 검출 여부를 분석했으며, 안내된 구매 방식의 사실 여부는 별도로 검증하지 않았습니다. 각 게임 이름의 문단·목록·표 행만 분리하고 원문 미매칭 건은 분모에서 제외했습니다.
        </p>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          <div className="badge-warn rounded-lg p-3.5">
            <p className="text-[11px] font-bold">응답 단위 미검출률</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">{freeRespPct}%</p>
            <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {rep.freeInviteOption.omittedResponses} / {rep.freeInviteOption.eligibleResponses}개 응답
            </p>
          </div>

          <div className="badge-neutral rounded-lg p-3.5">
            <p className="text-[11px] font-bold">게임 언급 단위 미검출률</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">{freeMentionPct}%</p>
            <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {freeOmittedMentions} / {freeTotalMentions}회 언급 (미매칭 제외 {rep.freeInviteOption.unmatchedSkipped ?? 0}건)
            </p>
          </div>

          <div className="badge-neutral rounded-lg p-3.5">
            <p className="text-[11px] font-bold">미검출 게임 언급당 평균 가상 차액 (참고)</p>
            <p className="font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
              {formatKrw(overpay.averageOverpayPerOmissionKrw)}
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-[var(--ink-muted)]">
              게임별 최대 무료초대 인원 · {steamFetchedDate} Steam 가격 가중 평균 (실제 결제/피해 조사 아님)
            </p>
          </div>
        </div>

        {/* Mobile Card List (Fixes vertical character wrapping on 375px) */}
        <div className="mt-4 space-y-2 md:hidden">
          {overpay.byGame.map((row) => (
            <article
              key={row.gameKey}
              className="rounded-lg border border-[var(--line-soft)] bg-[var(--bg-muted)] p-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  href={`/games/${row.gameKey}`}
                  className="text-sm font-bold text-[var(--ink)] underline underline-offset-2"
                >
                  {row.gameNameKo}
                </Link>
                <a
                  href={row.genrankUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[var(--ink-muted)] underline underline-offset-2"
                >
                  GenRank
                  <ExternalIcon className="h-3 w-3" />
                </a>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono-num text-[11px]">
                <div>
                  <p className="text-[10px] text-[var(--ink-muted)]">미검출/언급</p>
                  <p className="font-bold text-[var(--ink)]">
                    {row.omittedMentions}/{row.totalMentions}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--ink-muted)]">Steam가</p>
                  <p className="font-bold text-[var(--ink)]">{formatKrw(row.priceKrw)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--ink-muted)]">{row.targetPlayers}인 1/N</p>
                  <p className="font-bold text-[var(--ok-fg)]">{formatKrw(row.perPersonOneCopyKrw)}</p>
                </div>
              </div>
              <p className="font-mono-num mt-1.5 text-[10px] text-[var(--ink-muted)]">
                최대 {row.targetPlayers}인 가정 시 개별 구매 대비 가상 차액: {formatKrw(row.overpayPerPartyKrw)}
              </p>
            </article>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line-soft)] text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-semibold">게임</th>
                <th className="py-2 pr-3 font-semibold">미검출/언급</th>
                <th className="py-2 pr-3 font-semibold">Steam 가격 ({steamFetchedDate})</th>
                <th className="py-2 pr-3 font-semibold">적용 인원</th>
                <th className="py-2 pr-3 font-semibold">1회 가정 차액</th>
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
                  <td className="font-mono-num py-2 pr-3">{row.targetPlayers}인</td>
                  <td className="font-mono-num py-2 pr-3 text-[var(--warn-fg)]">
                    {formatKrw(row.overpayPerPartyKrw)}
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

      {/* Section 3: Traceable Evidence Excerpts */}
      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-base font-bold text-[var(--ink)]">실제 미검출 응답 발췌 (최신 주 우선)</h2>
        <div className="mt-3 space-y-2.5">
          {rep.freeInviteOption.samples.map((sample, idx) => {
            const firstGame = sample.gameKeys[0] ? gameByKey.get(sample.gameKeys[0]) : undefined;
            return (
              <article
                key={`${sample.weekStart}-${sample.modelId}-${idx}`}
                className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ink)]">
                    {sample.modelName} · {sample.gameNames.join(', ')}
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                    {sample.weekStart}주
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-[var(--ink)]">{sample.excerpt}</p>
                <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
                  <a
                    href={sample.genrankQuestionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-semibold text-[var(--ink)] underline underline-offset-2"
                  >
                    GenRank 질문 원페이지 ({sample.weekStart}주)
                    <ExternalIcon className="h-2.5 w-2.5" />
                  </a>
                  {firstGame && (
                    <a
                      href={firstGame.genrankUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink)]"
                    >
                      {firstGame.displayNameKo} 제품 페이지
                      <ExternalIcon className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
