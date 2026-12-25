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

  it('serializes concurrent seat check-ins without losing either update', async () => {
    const concCode = 'cnc7r2m';
    const now = new Date('2026-12-25T13:00:00Z');
    await createLiveRoom({
      editionRev: '2026-12-20-r2',
      gameKey: 'overcooked-2',
      partySize: 4,
      lowSpecRequired: false,
      hostNickname: '방장',
      hostOwnsGame: false,
      customCode: concCode,
      now,
    });

    try {
      const [res1, res2] = await Promise.all([
        updateLiveRoomSeat(
          concCode,
          { seatIndex: 1, nickname: '친구2', joined: true, ownsGame: true, padStatus: 'manual_yes' },
          new Date(now.getTime() + 100)
        ),
        updateLiveRoomSeat(
          concCode,
          { seatIndex: 2, nickname: '친구3', joined: true, ownsGame: false, padStatus: 'manual_no' },
          new Date(now.getTime() + 100)
        ),
      ]);

      expect(res1.ok).toBe(true);
      expect(res2.ok).toBe(true);

      const final = await loadLiveRoom(concCode, new Date(now.getTime() + 200));
      expect(final.ok).toBe(true);
      if (final.ok) {
        expect(final.room.seats[1]?.joined).toBe(true);
        expect(final.room.seats[1]?.ownsGame).toBe(true);
        expect(final.room.seats[2]?.joined).toBe(true);
        expect(final.room.seats[2]?.ownsGame).toBe(false);
      }
    } finally {
      await fs.rm(path.join(process.cwd(), '.local-blob', 'rooms', `${concCode}.json`), {
        force: true,
      });
    }
  });
});
