import { buildGenRankQuestionUrl, PRIMARY_QUESTION_SLUG } from '../catalog/steam-mapping';
import { extractGameProximityText, stripMarkdownToPlainText } from './omission-analyzer';
import { allocatePartySeats } from './seat-allocator';
import type {
  AiFirstMentionTicket,
  AiSeatingStageResult,
  EnrichedGameRecord,
  PartySeatInput,
  WeeklyRawResponse,
} from '../types';

function makeUnownedSeats(partySize: number): PartySeatInput[] {
  return Array.from({ length: partySize }, (_, idx) => ({
    id: `stage-${idx + 1}`,
    name: idx === 0 ? '나' : `친구 ${idx + 1}`,
    ownsGame: false,
    source: 'preset',
  }));
}

function findFirstAppearanceIndex(responseText: string, game: EnrichedGameRecord): number {
  const lower = responseText.toLowerCase();
  const terms = [game.displayNameKo, game.displayNameEn, ...game.aliases]
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  let earliest = Number.POSITIVE_INFINITY;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && idx < earliest) {
      earliest = idx;
    }
  }
  return earliest;
}

function buildCleanExcerpt(
  responseText: string,
  game: EnrichedGameRecord,
  allGames: EnrichedGameRecord[]
): string {
  const { text, matchedVerbatim } = extractGameProximityText(responseText, game, allGames);
  const raw = matchedVerbatim ? text.split('\n')[0] ?? text : stripMarkdownToPlainText(responseText);
  const oneLine = raw.replace(/\s+/g, ' ').trim();
  return oneLine.length > 150 ? `${oneLine.slice(0, 147).trim()}…` : oneLine;
}

/**
 * Evaluates the first-appearing catalog game in each weekly AI response against
 * `partySize`, then searches ONLY within that same response for a game that fits
 * the entire party on 0 or 1 purchase.
 *
 * Appearance order is explicitly treated as "처음 등장한 게임" (not an absolute
 * ranking claim) and never calls an external LLM.
 */
export function buildAiSeatingStage(
  responses: WeeklyRawResponse[],
  games: EnrichedGameRecord[],
  partySize: number,
  options: {
    questionSlug?: string;
    lowSpecRequired?: boolean;
  } = {}
): AiSeatingStageResult {
  const safePartySize = Math.max(2, Math.min(6, partySize));
  const seats = makeUnownedSeats(safePartySize);
  const lowSpecRequired = Boolean(options.lowSpecRequired);
  const questionUrl = buildGenRankQuestionUrl(options.questionSlug ?? PRIMARY_QUESTION_SLUG);

  const entityToGame = new Map<string, EnrichedGameRecord>();
  for (const g of games) {
    for (const id of g.genrankEntityIds) {
      entityToGame.set(id, g);
    }
  }

  const okResponses = responses.filter((r) => r.status === 'ok');
  const tickets: AiFirstMentionTicket[] = [];
  const altCounts = new Map<string, number>();

  for (const resp of okResponses) {
    const seen = new Set<string>();
    const ordered: Array<{ game: EnrichedGameRecord; pos: number; apiOrder: number }> = [];

    resp.entityIds.forEach((id, apiOrder) => {
      const g = entityToGame.get(id);
      if (!g || seen.has(g.key)) return;
      seen.add(g.key);
      ordered.push({
        game: g,
        pos: findFirstAppearanceIndex(resp.responseText, g),
        apiOrder,
      });
    });

    ordered.sort((a, b) => {
      if (a.pos !== b.pos) return a.pos - b.pos;
      return a.apiOrder - b.apiOrder;
    });

    const first = ordered[0]?.game;
    if (!first) continue;

    const firstAlloc = allocatePartySeats(first, seats, { lowSpecRequired });
    const firstFits = firstAlloc.canEveryonePlay;

    // Look strictly within the SAME AI response for 0-or-1-copy alternatives fitting everyone
    const oneCopyAlternatives = ordered
      .map((item) => ({
        game: item.game,
        pos: item.pos,
        apiOrder: item.apiOrder,
        alloc: allocatePartySeats(item.game, seats, { lowSpecRequired }),
      }))
      .filter(({ game, alloc }) => {
        if (!alloc.canEveryonePlay || alloc.copiesToBuy > 1) return false;
        if (lowSpecRequired && game.lowSpecTier === 'HIGH' && !game.isLowSpecRecommended) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.alloc.copiesToBuy !== b.alloc.copiesToBuy) {
          return a.alloc.copiesToBuy - b.alloc.copiesToBuy;
        }
        // Prefer paid 1-copy (1/N split) when party wants to compare purchase cost, or free if same
        if (a.alloc.smartAdditionalCostKrw !== b.alloc.smartAdditionalCostKrw) {
          return a.alloc.smartAdditionalCostKrw - b.alloc.smartAdditionalCostKrw;
        }
        if (a.pos !== b.pos) return a.pos - b.pos;
        return a.apiOrder - b.apiOrder;
      });

    const paidFallbacks = ordered
      .map((item) => ({
        game: item.game,
        alloc: allocatePartySeats(item.game, seats, { lowSpecRequired }),
      }))
      .filter(({ alloc }) => alloc.canEveryonePlay);

    const bestAlt = oneCopyAlternatives[0] ?? null;
    if (bestAlt) {
      altCounts.set(bestAlt.game.key, (altCounts.get(bestAlt.game.key) ?? 0) + 1);
    }

    tickets.push({
      modelId: resp.modelId,
      modelName: resp.modelName,
      weekStart: resp.weekStart,
      firstGameKey: first.key,
      firstGameNameKo: first.displayNameKo,
      firstGameMaxPlayers: first.maxPlayers,
      firstGameInviteMode: first.inviteMode,
      firstGameFits: firstFits,
      firstGameOverflow: firstAlloc.overflowCount,
      firstGameCopiesToBuy: firstAlloc.copiesToBuy,
      firstGamePriceKrw: firstAlloc.smartAdditionalCostKrw,
      firstGameExcerpt: buildCleanExcerpt(resp.responseText, first, games),
      alternativeGameKey: bestAlt?.game.key ?? null,
      alternativeGameNameKo: bestAlt?.game.displayNameKo ?? null,
      alternativeInviteMode: bestAlt?.game.inviteMode ?? null,
      alternativeCopiesToBuy: bestAlt ? bestAlt.alloc.copiesToBuy : null,
      alternativePriceKrw: bestAlt ? bestAlt.alloc.smartAdditionalCostKrw : null,
      alternativeExcerpt: bestAlt
        ? buildCleanExcerpt(resp.responseText, bestAlt.game, games)
        : null,
      alternativeCandidates: oneCopyAlternatives.map((a) => ({
        key: a.game.key,
        nameKo: a.game.displayNameKo,
      })),
      paidFallbackGameKey: bestAlt ? null : paidFallbacks[0]?.game.key ?? null,
      paidFallbackGameNameKo: bestAlt ? null : paidFallbacks[0]?.game.displayNameKo ?? null,
      genrankQuestionUrl: questionUrl,
      firstGameGenrankUrl: first.genrankUrl,
      alternativeGenrankUrl: bestAlt?.game.genrankUrl ?? null,
    });
  }

  const firstMentionFitCount = tickets.filter((t) => t.firstGameFits).length;
  const reassignedOneCopyCount = tickets.filter((t) => t.alternativeGameKey !== null).length;

  // Choose the most frequently surfaced 1-copy game across responses for this party size
  // (ties broken by mention order / preferred paid 1-copy game like Overcooked! 2)
  let recommendedGameKey = '';
  if (altCounts.size > 0) {
    const rankedAlts = Array.from(altCounts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const ga = games.find((g) => g.key === a[0]);
      const gb = games.find((g) => g.key === b[0]);
      return (gb?.latestWeekMentions ?? 0) - (ga?.latestWeekMentions ?? 0);
    });
    // Prefer Overcooked! 2 over Stardew Valley on exact tie for 4P clarity (Remote Play 4P + low-spec + classic 1/N)
    const topCount = rankedAlts[0]![1];
    const tied = rankedAlts.filter(([, c]) => c === topCount).map(([k]) => k);
    recommendedGameKey = tied.includes('overcooked-2') ? 'overcooked-2' : tied[0]!;
  } else {
    const firstFit = tickets.find((t) => t.firstGameFits)?.firstGameKey;
    const anyFit = games.find((g) => allocatePartySeats(g, seats, { lowSpecRequired }).canEveryonePlay)?.key;
    recommendedGameKey = firstFit ?? anyFit ?? games[0]?.key ?? 'overcooked-2';
  }

  return {
    weekStart: okResponses[0]?.weekStart ?? '',
    partySize: safePartySize,
    totalModels: tickets.length,
    firstMentionFitCount,
    reassignedOneCopyCount,
    recommendedGameKey,
    tickets,
  };
}
