import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { roomToSeatInputs } from '@/lib/engine/room-utils';
import { allocatePartySeats } from '@/lib/engine/seat-allocator';
import { loadEditionBundle } from '@/lib/storage/blob-loader';
import { createLiveRoom } from '@/lib/storage/room-store';

export const dynamic = 'force-dynamic';

const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_ROOMS = 10;
const GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const GLOBAL_MAX_ROOMS = 60;

const ipBuckets = new Map<string, number[]>();
let globalTimestamps: number[] = [];

function checkRoomRateLimit(request: NextRequest): boolean {
  const now = Date.now();
  globalTimestamps = globalTimestamps.filter((ts) => now - ts < GLOBAL_WINDOW_MS);
  if (globalTimestamps.length >= GLOBAL_MAX_ROOMS) return false;

  const fwd = request.headers.get('x-forwarded-for');
  const ip = fwd ? fwd.split(',')[0]?.trim() || 'unknown' : 'unknown';
  const prev = (ipBuckets.get(ip) ?? []).filter((ts) => now - ts < IP_WINDOW_MS);
  if (prev.length >= IP_MAX_ROOMS) {
    ipBuckets.set(ip, prev);
    return false;
  }

  prev.push(now);
  ipBuckets.set(ip, prev);
  globalTimestamps.push(now);

  if (ipBuckets.size > 500) {
    for (const [k, v] of ipBuckets.entries()) {
      const alive = v.filter((ts) => now - ts < IP_WINDOW_MS);
      if (alive.length === 0) ipBuckets.delete(k);
      else ipBuckets.set(k, alive);
    }
  }
  return true;
}

const createRoomSchema = z
  .object({
    gameKey: z.string().trim().min(1).max(80),
    partySize: z.coerce.number().int().min(2).max(6).default(4),
    lowSpecRequired: z.boolean().default(false),
    hostNickname: z.string().trim().max(20).optional(),
    hostOwnsGame: z.boolean().default(false),
    hostPadStatus: z.enum(['unknown', 'detected', 'manual_yes', 'manual_no']).default('unknown'),
    hostDetectedPadCount: z.coerce.number().int().min(0).max(4).default(0),
  })
  .refine(
    (data) => !(data.hostPadStatus === 'detected' && data.hostDetectedPadCount < 1),
    {
      message: '패드 자동 감지 상태일 때는 감지된 패드 개수가 1 이상이어야 합니다.',
      path: ['hostDetectedPadCount'],
    }
  );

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

  if (!checkRoomRateLimit(request)) {
    return NextResponse.json(
      {
        error:
          '방 생성 요청이 많아 잠시 제한되었습니다. 잠시 후 다시 시도하거나 디스코드 소집장을 바로 복사해 사용해 주세요.',
      },
      {
        status: 429,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
      }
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

  if (parsed.data.partySize > game.maxPlayers) {
    return NextResponse.json(
      {
        error: `${game.displayNameKo}은(는) 최대 ${game.maxPlayers}인까지 가능해 ${parsed.data.partySize}명 티켓을 만들 수 없습니다.`,
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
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
      {
        error:
          '실시간 파티 티켓을 생성하지 못했습니다. 디스코드 소집장 복사로 바로 공유할 수 있습니다.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
