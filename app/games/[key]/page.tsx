import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { PartyLobbyClient } from '@/components/party/PartyLobbyClient';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import type { PartySeatInput } from '@/lib/types';

export const dynamic = 'force-dynamic';

interface GamePageProps {
  params: Promise<{ key: string }>;
}

export async function generateMetadata({ params }: GamePageProps): Promise<Metadata> {
  const { key } = await params;
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return { title: '게임 정보 오류', robots: { index: false, follow: false } };
  }
  const game = loaded.bundle.games.find((g) => g.key === key);
  if (!game) {
    return { title: '찾을 수 없는 게임', robots: { index: false, follow: false } };
  }
  const priceLabel = game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw);
  const fetchedDate = game.steam.fetchedAt ? game.steam.fetchedAt.slice(0, 10) : '최근 수집';
  return {
    title: `${game.displayNameKo} — 1/N 인당 단가·좌석 배정`,
    description: `${game.displayNameKo}(${game.displayNameEn}) Steam ${priceLabel}(${fetchedDate} 수집), 최대 ${game.maxPlayers}인. ${game.inviteNoteKo} (${loaded.bundle.latestWeekStart}주 GenRank 8주 ${game.totalMentions8w}회 언급)`,
    alternates: { canonical: `/games/${game.key}` },
    openGraph: {
      title: `${game.displayNameKo} — 한 명만 사면 돼?`,
      description: `최대 ${game.maxPlayers}인 · Steam ${priceLabel} · ${game.inviteNoteKo}`,
      images: [{ url: `/api/og?game=${encodeURIComponent(game.key)}`, width: 1200, height: 630 }],
    },
  };
}

export default async function GameDetailPage({ params }: GamePageProps) {
  const { key } = await params;
  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return (
      <section className="ticket-frame p-5 text-sm">
        <h1 className="font-bold text-[var(--stop-fg)]">데이터 저장소에 연결하지 못했습니다</h1>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">{loaded.message}</p>
      </section>
    );
  }

  const { bundle } = loaded;
  const game = bundle.games.find((g) => g.key === key);
  if (!game) notFound();

  const itadUrl = `https://isthereanydeal.com/steam/app/${game.steamAppId}/`;
  const freeOmission = bundle.omissionReport.freeInviteOption.byGame.find((x) => x.gameKey === game.key);
  const twoOmission = bundle.omissionReport.twoPlayerLimit.byGame.find((x) => x.gameKey === game.key);

  const scenarios = [2, 3, 4, 6].map((n) => {
    const seats: PartySeatInput[] = Array.from({ length: n }, (_, i) => ({
      id: `s-${i}`,
      name: i === 0 ? '나' : `친구 ${i + 1}`,
      ownsGame: false,
      source: 'preset',
    }));
    return { n, alloc: allocatePartySeats(game, seats) };
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <Link href="/" className="font-bold text-[var(--ink)] underline underline-offset-2">
          ← 1/N 공구 티켓으로 돌아가기
        </Link>
        <span className="font-mono-num">측정 주 {bundle.latestWeekStart}</span>
      </div>

      <section className="ticket-frame p-4 sm:p-5">
        <h1 className="font-display text-2xl text-[var(--ink)] sm:text-3xl">
          {game.displayNameKo}
          <span className="ml-2 font-sans text-sm font-semibold text-[var(--ink-muted)]">
            {game.displayNameEn}
          </span>
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]">{game.inviteNoteKo}</p>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <a
            href={game.genrankUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-3 py-1.5 font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            GenRank 제품 원페이지
            <ExternalIcon className="h-3 w-3" />
          </a>
          <a
            href={game.steamStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-3 py-1.5 font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            Steam 상점 ({game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)})
            <ExternalIcon className="h-3 w-3" />
          </a>
          {!game.steam.isFree && (
            <a
              href={itadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-3 py-1.5 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
            >
              공식 리셀러·역대 최저가 (ITAD)
              <ExternalIcon className="h-3 w-3" />
            </a>
          )}
          {game.officialRuleUrl !== game.steamStoreUrl && (
            <a
              href={game.officialRuleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-3 py-1.5 font-semibold text-[var(--ink)]"
            >
              공식 초대 안내
              <ExternalIcon className="h-3 w-3" />
            </a>
          )}
        </div>
        {!game.steam.isFree && (
          <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
            * 서드파티 공식 리셀러 키는 환불 불가 및 한국(KR) 등록 가능 여부를 결제 전 반드시 확인하세요.
          </p>
        )}
      </section>

      <PartyLobbyClient
        games={[game]}
        latestWeekStart={bundle.latestWeekStart}
        steamFetchedDate={game.steam.fetchedAt ? game.steam.fetchedAt.slice(0, 10) : '최근 수집'}
        editionRev={bundle.editionRev}
        initialGameKey={game.key}
        initialSeats={Math.min(4, game.maxPlayers)}
        compactMode
      />

      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-sm font-bold text-[var(--ink)]">
          인원수별 1/N 더치페이 시뮬레이션 (전원 미보유 신규 구매 기준)
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line-soft)] text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-semibold">인원</th>
                <th className="py-2 pr-3 font-semibold">전원 참여</th>
                <th className="py-2 pr-3 font-semibold">구매 수량</th>
                <th className="py-2 pr-3 font-semibold">총 결제액</th>
                <th className="py-2 pr-3 font-semibold">1/N 인당</th>
                <th className="py-2 font-semibold">초대 절약</th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map(({ n, alloc }) => (
                <tr key={n} className="border-b border-[var(--line-soft)]/50">
                  <td className="font-mono-num py-2 pr-3 font-bold text-[var(--ink)]">{n}명</td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        alloc.canEveryonePlay ? 'badge-ok' : 'badge-stop'
                      }`}
                    >
                      {alloc.canEveryonePlay ? '가능' : `초과 ${alloc.overflowCount}명`}
                    </span>
                  </td>
                  <td className="font-mono-num py-2 pr-3 font-semibold">{alloc.copiesToBuy}개</td>
                  <td className="font-mono-num py-2 pr-3">{formatKrw(alloc.smartAdditionalCostKrw)}</td>
                  <td className="font-mono-num py-2 pr-3 font-bold text-[var(--ok-fg)]">
                    {alloc.dutchPaySplit.remainderKrw > 0
                      ? alloc.dutchPaySplit.summaryKo
                      : formatKrw(alloc.dutchPaySplit.basePerPersonKrw)}
                  </td>
                  <td className="font-mono-num py-2 font-bold text-[var(--ok-fg)]">
                    {alloc.savedKrw > 0 ? `-${formatKrw(alloc.savedKrw)}` : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {(freeOmission || twoOmission) && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {freeOmission && (
              <div className="badge-warn rounded p-3 text-xs">
                <p className="font-bold">8주간 무료 초대 안내 누락</p>
                <p className="font-mono-num mt-1 text-base font-bold text-[var(--ink)]">
                  {freeOmission.omitted}/{freeOmission.mentions}회 ({Math.round(freeOmission.omittedRate * 100)}%)
                </p>
              </div>
            )}
            {twoOmission && (
              <div className="badge-stop rounded p-3 text-xs">
                <p className="font-bold">8주간 2인 제한 안내 누락</p>
                <p className="font-mono-num mt-1 text-base font-bold text-[var(--ink)]">
                  {twoOmission.omitted}/{twoOmission.mentions}회 ({Math.round(twoOmission.omittedRate * 100)}%)
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
