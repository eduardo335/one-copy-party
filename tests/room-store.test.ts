import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createLiveRoom, loadLiveRoom, updateLiveRoomSeat } from '@/lib/storage/room-store';

const testCode = 'tst9x2k';

afterAll(async () => {
  await fs.rm(path.join(process.cwd(), '.local-blob', 'rooms', `${testCode}.json`), {
    force: true,
  });
});

describe('room-store (local atomic fallback)', () => {
  it('creates a room, checks in a friend with ownership, rejects expired rooms and invalid codes', async () => {
    const now = new Date('2026-12-25T12:00:00Z');
    const created = await createLiveRoom({
      editionRev: '2026-12-20-r1',
      gameKey: 'overcooked-2',
      partySize: 4,
      lowSpecRequired: false,
      hostNickname: '호스트',
      hostOwnsGame: false,
      hostPadStatus: 'detected',
      hostDetectedPadCount: 1,
      customCode: testCode,
      now,
    });
    expect(created.room.code).toBe(testCode);
    expect(created.room.seats[0]?.joined).toBe(true);
    expect(created.room.seats[0]?.ownsGame).toBe(false);

    const updated = await updateLiveRoomSeat(
      testCode,
      {
        seatIndex: 2,
        nickname: '친구3',
        joined: true,
        ownsGame: true,
        padStatus: 'manual_yes',
      },
      new Date(now.getTime() + 1000)
    );
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.room.seats[2]?.ownsGame).toBe(true);
      expect(updated.room.seats[2]?.nickname).toBe('친구3');
      expect(updated.room.seats[2]?.padStatus).toBe('manual_yes');
    }

    const expired = await loadLiveRoom(testCode, new Date(now.getTime() + 25 * 60 * 60 * 1000));
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe('EXPIRED');

    const bad = await loadLiveRoom('../hack');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe('INVALID_CODE');
  });
});
