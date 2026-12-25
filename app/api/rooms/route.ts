import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { roomToSeatInputs } from '@/lib/engine/room-utils';
import { allocatePartySeats } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import { createLiveRoom } from '@/lib/storage/room-store';

export const dynamic = 'force-dynamic';

const createRoomSchema = z.object({
  gameKey: z.string().trim().min(1).max(80),
  partySize: z.coerce.number().int().min(2).max(6).default(4),
  lowSpecRequired: z.boolean().default(false),
  hostNickname: z.string().trim().max(20).optional(),
  hostOwnsGame: z.boolean().default(false),
  hostPadStatus: z.enum(['unknown', 'detected', 'manual_yes', 'manual_no']).default('unknown'),
  hostDetectedPadCount: z.coerce.number().int().min(0).max(4).default(0),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: '잘못된 요청 본문입니다.' }, { status: 400 });
  }

  const parsed = createRoomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '입력값이 올바르지 않습니다.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const loaded = await loadEditionBundle();
  if (!loaded.ok) {
    return NextResponse.json({ error: loaded.message }, { status: 503 });
  }

  const game = loaded.bundle.games.find((g) => g.key === parsed.data.gameKey);
  if (!game) {
    return NextResponse.json({ error: '등록되지 않은 게임입니다.' }, { status: 404 });
  }

  try {
    const { room, source } = await createLiveRoom({
      editionRev: loaded.bundle.editionRev,
      gameKey: game.key,
      partySize: parsed.data.partySize,
      lowSpecRequired: parsed.data.lowSpecRequired,
      hostNickname: parsed.data.hostNickname,
      hostOwnsGame: parsed.data.hostOwnsGame,
      hostPadStatus: parsed.data.hostPadStatus,
      hostDetectedPadCount: parsed.data.hostDetectedPadCount,
    });

    const allocation = allocatePartySeats(game, roomToSeatInputs(room), {
      lowSpecRequired: room.lowSpecRequired,
    });

    return NextResponse.json(
      {
        room,
        game,
        allocation,
        storageSource: source,
        roomUrl: `/room/${room.code}`,
      },
      {
        status: 201,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch {
    return NextResponse.json(
      { error: '실시간 파티 티켓을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
