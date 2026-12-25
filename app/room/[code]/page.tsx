import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LiveRoomClient } from '@/components/room/LiveRoomClient';
import { roomToSeatInputs } from '@/lib/engine/room-utils';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import { loadLiveRoom } from '@/lib/storage/room-store';

export const dynamic = 'force-dynamic';

interface RoomPageProps {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ params }: RoomPageProps): Promise<Metadata> {
  const { code } = await params;
  const loadedRoom = await loadLiveRoom(code);
  if (!loadedRoom.ok) {
    return {
      title: '파티 티켓을 열 수 없습니다',
      robots: { index: false, follow: false },
    };
  }
  const { room } = loadedRoom;
  let loadedBundle = await loadEditionBundle(room.editionRev);
  if (!loadedBundle.ok) loadedBundle = await loadEditionBundle();
  const game = loadedBundle.ok
    ? loadedBundle.bundle.games.find((g) => g.key === room.gameKey)
    : undefined;
  const joined = room.seats.slice(0, room.partySize).filter((s) => s.joined).length;
  const alloc = game
    ? allocatePartySeats(game, roomToSeatInputs(room), { lowSpecRequired: room.lowSpecRequired })
    : undefined;

  return {
    title: game
      ? `[${joined}/${room.partySize}] ${game.displayNameKo} 실시간 탑승 티켓`
      : '실시간 협동게임 탑승 티켓',
    description: alloc
      ? `현재 추가 결제 총액 ${formatKrw(alloc.smartAdditionalCostKrw)} · ${alloc.verdictBadgeKo}`
      : '친구들이 각자 보유 여부와 컨트롤러를 체크하면 가격이 실시간으로 바뀝니다.',
    robots: { index: false, follow: false },
    openGraph: {
      images: [
        {
          url: `/api/og?room=${encodeURIComponent(room.code)}&v=${encodeURIComponent(room.updatedAt)}`,
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}

export default async function RoomPage({ params, searchParams }: RoomPageProps) {
  const { code } = await params;
  const sp = await searchParams;
  const loadedRoom = await loadLiveRoom(code);

  if (!loadedRoom.ok) {
    if (loadedRoom.reason === 'NOT_FOUND' || loadedRoom.reason === 'INVALID_CODE') {
      notFound();
    }
    return (
      <section className="ticket-frame space-y-3 p-5 text-sm">
        <h1 className="font-bold text-[var(--stop-fg)]">
          {loadedRoom.reason === 'EXPIRED'
            ? '만료된 파티 티켓입니다'
            : '파티 티켓을 불러오지 못했습니다'}
        </h1>
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">{loadedRoom.message}</p>
        <Link
          href="/"
          className="inline-flex rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-2 text-xs font-bold text-[var(--accent-invert-fg)]"
        >
          새 티켓 발급하러 가기
        </Link>
      </section>
    );
  }

  const { room } = loadedRoom;
  let loadedBundle = await loadEditionBundle(room.editionRev);
  if (!loadedBundle.ok) loadedBundle = await loadEditionBundle();
  if (!loadedBundle.ok) {
    return (
      <section className="ticket-frame p-5 text-sm">
        <h1 className="font-bold text-[var(--stop-fg)]">데이터 저장소에 연결하지 못했습니다</h1>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">{loadedBundle.message}</p>
      </section>
    );
  }

  const game = loadedBundle.bundle.games.find((g) => g.key === room.gameKey);
  if (!game) notFound();

  const allocation = allocatePartySeats(game, roomToSeatInputs(room), {
    lowSpecRequired: room.lowSpecRequired,
  });

  const asParam = Number(firstParam(sp.as));
  const initialSeatParam =
    Number.isInteger(asParam) && asParam >= 1 && asParam <= room.partySize
      ? asParam - 1
      : undefined;

  return (
    <LiveRoomClient
      initialRoom={room}
      initialGame={game}
      initialAllocation={allocation}
      initialSeatParam={initialSeatParam}
    />
  );
}
