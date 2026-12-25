import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { roomToSeatInputs } from '@/lib/engine/room-utils';
import { allocatePartySeats } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import { loadLiveRoom, updateLiveRoomSeat } from '@/lib/storage/room-store';

export const dynamic = 'force-dynamic';

const patchSeatSchema = z
  .object({
    seatIndex: z.coerce.number().int().min(0).max(5),
    nickname: z.string().trim().max(20).optional(),
    joined: z.boolean().default(true),
    ownsGame: z.boolean(),
    padStatus: z.enum(['unknown', 'detected', 'manual_yes', 'manual_no']).default('unknown'),
    detectedPadCount: z.coerce.number().int().min(0).max(4).default(0),
  })
  .refine(
    (data) => !(data.padStatus === 'detected' && data.detectedPadCount < 1),
    {
      message: '패드 자동 감지 상태일 때는 감지된 패드 개수가 1 이상이어야 합니다.',
      path: ['detectedPadCount'],
    }
  );

function errorStatus(
  reason: 'INVALID_CODE' | 'NOT_FOUND' | 'EXPIRED' | 'CONFLICT' | 'STORAGE_UNAVAILABLE'
): number {
  switch (reason) {
    case 'INVALID_CODE':
      return 400;
    case 'NOT_FOUND':
      return 404;
    case 'EXPIRED':
      return 410;
    case 'CONFLICT':
      return 409;
    default:
      return 503;
  }
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const loadedRoom = await loadLiveRoom(code);
  if (!loadedRoom.ok) {
    return NextResponse.json(
      { error: loadedRoom.message, reason: loadedRoom.reason },
      { status: errorStatus(loadedRoom.reason), headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { room } = loadedRoom;
  let loadedBundle = await loadEditionBundle(room.editionRev);
  if (!loadedBundle.ok) {
    loadedBundle = await loadEditionBundle();
  }
  if (!loadedBundle.ok) {
    return NextResponse.json(
      { error: loadedBundle.message },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const game = loadedBundle.bundle.games.find((g) => g.key === room.gameKey);
  if (!game) {
    return NextResponse.json(
      { error: '게임 정보를 찾을 수 없습니다.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const allocation = allocatePartySeats(game, roomToSeatInputs(room), {
    lowSpecRequired: room.lowSpecRequired,
  });

  return NextResponse.json(
    {
      room,
      game,
      allocation,
      storageSource: loadedRoom.source,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: '잘못된 요청 본문입니다.' }, { status: 400 });
  }

  const parsed = patchSeatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '좌석 입력값이 올바르지 않습니다.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await updateLiveRoomSeat(code, parsed.data);
  if (!updated.ok) {
    return NextResponse.json(
      { error: updated.message, reason: updated.reason },
      { status: errorStatus(updated.reason), headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { room } = updated;
  let loadedBundle = await loadEditionBundle(room.editionRev);
  if (!loadedBundle.ok) {
    loadedBundle = await loadEditionBundle();
  }
  if (!loadedBundle.ok) {
    return NextResponse.json(
      { error: loadedBundle.message },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const game = loadedBundle.bundle.games.find((g) => g.key === room.gameKey);
  if (!game) {
    return NextResponse.json(
      { error: '게임 정보를 찾을 수 없습니다.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const allocation = allocatePartySeats(game, roomToSeatInputs(room), {
    lowSpecRequired: room.lowSpecRequired,
  });

  return NextResponse.json(
    {
      room,
      game,
      allocation,
      storageSource: updated.source,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
