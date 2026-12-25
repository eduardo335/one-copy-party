import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAiSeatingStage } from '@/lib/engine/ai-seating';
import type { PartyEditionBundle } from '@/lib/types';

describe('buildAiSeatingStage (real 2026-12-20 bundle)', () => {
  const bundlePath = path.join(process.cwd(), '.local-blob', 'editions', '2026-12-20-r1', 'bundle.json');
  const hasLocal = fs.existsSync(bundlePath);

  it.skipIf(!hasLocal)('finds 0/6 first-mention fits for 4 players and reassigns 4/6 inside same AI answers', () => {
    const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8')) as PartyEditionBundle;
    const stage4 = buildAiSeatingStage(bundle.latestWeekResponses, bundle.games, 4);
    expect(stage4.totalModels).toBe(6);
    expect(stage4.firstMentionFitCount).toBe(0);
    expect(stage4.reassignedOneCopyCount).toBe(4);
    expect(stage4.recommendedGameKey).toBe('overcooked-2');

    const stage2 = buildAiSeatingStage(bundle.latestWeekResponses, bundle.games, 2);
    expect(stage2.firstMentionFitCount).toBe(6);
  });
});
