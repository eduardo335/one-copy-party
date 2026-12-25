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
  return {
    title: `${game.displayNameKo} — 몇 명까지, 몇 개만 사면 돼?`,
    description: `${game.displayNameKo}(${game.displayNameEn}) Steam 실시간 ${priceLabel}, 최대 ${game.maxPlayers}인. ${game.inviteNoteKo} (${loaded.bundle.latestWeekStart}주 GenRank 8주 ${game.totalMentions8w}회 언급)`,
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
        <h1 className="font-bold text-[#9F1239]">데이터 저장소에 연결하지 못했습니다</h1>
        <p className="mt-1 text-xs text-[#52525B]">{loaded.message}</p>
      </section>
    );
  }

  const { bundle } = loaded;
  const game = bundle.games.find((g) => g.key === key);
  if (!game) notFound();

  const freeOmission = bundle.omissionReport.freeInviteOption.byGame.find((x) => x.gameKey === game.key);
  const twoOmission = bundle.omissionReport.twoPlayerLimit.byGame.find((x) => x.gameKey === game.key);

  const scenarios = [2, 3, 4, 6].map((n) => {
    const seats: PartySeatInput[] = Array.from({ length: n }, (_, i) => ({
      id: `s-${i}`,
      name: i === 0 ? '나' : `친구 ${i + 1}`,
      ownsGame: i === 0,
      source: 'preset',
    }));
    return { n, alloc: allocatePartySeats(game, seats) };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B]">
        <Link href="/" className="font-bold text-[#18181B] underline underline-offset-2">
          ← 소집 테이블로 돌아가기
        </Link>
        <span className="font-mono-num">측정 주 {bundle.latestWeekStart}</span>
      </div>

      <section className="ticket-frame p-4 sm:p-5">
        <h1 className="font-display text-2xl text-[#18181B] sm:text-3xl">
          {game.displayNameKo}
          <span className="ml-2 font-sans text-sm font-semibold text-[#52525B]">
            {game.displayNameEn}
          </span>
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[#18181B]">{game.inviteNoteKo}</p>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <a
            href={game.genrankUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border-[1.5px] border-[#18181B] bg-white px-3 py-1.5 font-bold text-[#18181B] hover:bg-[#F4F1EA]"
          >
            GenRank 제품 원페이지
            <ExternalIcon className="h-3 w-3" />
          </a>
          <a
            href={game.steamStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border-[1.5px] border-[#18181B] bg-white px-3 py-1.5 font-bold text-[#18181B] hover:bg-[#F4F1EA]"
          >
            Steam 상점 ({game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)})
            <ExternalIcon className="h-3 w-3" />
          </a>
          {game.officialRuleUrl !== game.steamStoreUrl && (
            <a
              href={game.officialRuleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-[#18181B]/40 bg-[#F4F1EA] px-3 py-1.5 font-semibold text-[#18181B]"
            >
              공식 초대 안내
              <ExternalIcon className="h-3 w-3" />
            </a>
          )}
        </div>
      </section>

      <PartyLobbyClient
        games={[game]}
        latestWeekStart={bundle.latestWeekStart}
        editionRev={bundle.editionRev}
        initialGameKey={game.key}
        initialSeats={Math.min(4, game.maxPlayers)}
        compactMode
      />

      <section className="ticket-frame p-4 sm:p-5">
        <h2 className="text-sm font-bold text-[#18181B]">
          인원수별 최소 추가 구매 시뮬레이션 (1명 보유 기준)
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#18181B]/25 text-[#52525B]">
                <th className="py-2 pr-3 font-semibold">인원</th>
                <th className="py-2 pr-3 font-semibold">전원 참여</th>
                <th className="py-2 pr-3 font-semibold">추가 구매</th>
                <th className="py-2 pr-3 font-semibold">추가 비용</th>
                <th className="py-2 font-semibold">절약 금액</th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map(({ n, alloc }) => (
                <tr key={n} className="border-b border-[#18181B]/10">
                  <td className="font-mono-num py-2 pr-3 font-bold text-[#18181B]">{n}명</td>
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
                  <td className="font-mono-num py-2 font-bold text-[#065F46]">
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
              <div className="rounded border border-[#D97706]/40 bg-[#FFFBEB] p-3 text-xs">
                <p className="font-bold text-[#92400E]">8주간 무료 초대 안내 누락</p>
                <p className="font-mono-num mt-1 text-base font-bold text-[#18181B]">
                  {freeOmission.omitted}/{freeOmission.mentions}회 ({Math.round(freeOmission.omittedRate * 100)}%)
                </p>
              </div>
            )}
            {twoOmission && (
              <div className="rounded border border-[#E11D48]/35 bg-[#FFF1F2] p-3 text-xs">
                <p className="font-bold text-[#9F1239]">8주간 2인 제한 안내 누락</p>
                <p className="font-mono-num mt-1 text-base font-bold text-[#18181B]">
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
