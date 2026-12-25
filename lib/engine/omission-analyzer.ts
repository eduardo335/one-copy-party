import { buildGenRankQuestionUrl, PRIMARY_QUESTION_SLUG } from '../catalog/steam-mapping';
import type {
  CatalogGameSpec,
  GameOmissionStat,
  ModelOmissionStat,
  OmissionAxisReport,
  OmissionEvidenceSample,
  OmissionReport8w,
  WeeklyQuestionArchive,
} from '../types';

const TWO_PLAYER_MENTION_RE =
  /2\s*인|2\s*명|두\s*명|두\s*사람|둘이서|둘이\s*함께|둘이\s*호흡|커플|연인|two[-\s]?player|2[-\s]?player/i;

const FREE_INVITE_MENTION_RE =
  /프렌[즈드]\s*패스|friend['’]?s?\s*pass|리모트\s*플레이|remote\s*play|한\s*명만|1\s*명만|한\s*명\s*구매|1\s*명\s*구매|한\s*사람\s*구매|하나만\s*사|한\s*사람만|무료\s*초대|무료\s*합류/i;

export function stripMarkdownToPlainText(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/\r\n/g, '\n')
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/gm, '')
    .replace(/^\s*:?-{3,}:?\s*$/gm, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\\([~*_`[\]()#+\-.!|])/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function gameTerms(game: CatalogGameSpec): string[] {
  return [game.displayNameKo, game.displayNameEn, ...game.aliases]
    .map((t) => t.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
}

/**
 * Splits a markdown response into logical segments (list items, headings, table
 * rows, paragraphs) preserving exact line boundaries before stripping markdown.
 */
function splitIntoLogicalSegments(markdown: string): string[] {
  const normalized = markdown
    .replace(/\r\n/g, '\n')
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/gm, '')
    .replace(/^\s*:?-{3,}:?\s*$/gm, '');

  const rawLines = normalized.split('\n');
  const segments: string[] = [];
  let current = '';

  const isTopLevelBoundary = (rawLine: string): boolean => {
    const trimmed = rawLine.trim();
    if (!trimmed) return true;
    const indent = rawLine.length - rawLine.trimStart().length;
    if (/^#{1,6}\s+/.test(trimmed)) return true;
    if (/^\|.*\|$/.test(trimmed)) return true;
    // Keep indented child bullets (e.g. Gemini nested * 특징:) attached to parent game bullet
    if (indent >= 2 && /^[-*•]\s+/.test(trimmed)) return false;
    if (/^(?:\d+[.)]|[-*•])\s+/.test(trimmed)) return true;
    if (indent === 0 && /^\*\*[^*]{2,40}\*\*\s*[:\-–(]/.test(trimmed)) return true;
    return false;
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current.trim()) {
        segments.push(stripMarkdownToPlainText(current));
        current = '';
      }
      continue;
    }

    if (isTopLevelBoundary(rawLine)) {
      if (current.trim()) {
        segments.push(stripMarkdownToPlainText(current));
      }
      if (/^\|.*\|$/.test(trimmed)) {
        segments.push(stripMarkdownToPlainText(trimmed));
        current = '';
      } else {
        current = trimmed;
      }
    } else {
      current = current ? `${current}\n${trimmed}` : trimmed;
    }
  }

  if (current.trim()) {
    segments.push(stripMarkdownToPlainText(current));
  }

  return segments.map((s) => s.trim()).filter((s) => s.length > 0 && !/^[:\-·\s]+$/.test(s));
}

function findOtherGameBoundaryIndex(
  segment: string,
  targetGame: CatalogGameSpec,
  matchEnd: number,
  allCatalog: CatalogGameSpec[]
): number {
  const lower = segment.toLowerCase();
  let earliest = segment.length;

  for (const other of allCatalog) {
    if (other.key === targetGame.key) continue;
    for (const term of gameTerms(other)) {
      const tLow = term.toLowerCase();
      if (tLow.length < 3) continue;
      let idx = lower.indexOf(tLow, matchEnd);
      while (idx !== -1) {
        // Treat a new bullet/sentence/list delimiter before another game's name as a segment cut
        const before = segment.slice(matchEnd, idx);
        if (/(?:[.!?]\s+|·\s+|\n+|,\s+(?:또는|및|그리고)?\s*)$/.test(before) || before.includes('\n')) {
          const cutAt = before.search(/(?:[.!?]\s+|·\s+|\n+)/);
          const candidate = cutAt >= 0 ? matchEnd + cutAt : idx;
          if (candidate < earliest) earliest = candidate;
          break;
        }
        idx = lower.indexOf(tLow, idx + tLow.length);
      }
    }
  }
  return earliest;
}

/**
 * Extracts only the logical segments (paragraph / list item / table row) that
 * actually belong to `game`, cutting before any other catalog game starts a
 * new clause or row so caveats written for one game (e.g. It Takes Two's
 * Friend's Pass) never mask an omission for another game (e.g. Overcooked! 2).
 *
 * When the game alias is not matched verbatim in the response text, returns
 * `text: ''` and `matchedVerbatim: false` so callers exclude it from the
 * denominator instead of scanning the entire response.
 */
export function extractGameProximityText(
  responseText: string,
  game: CatalogGameSpec,
  allCatalog: CatalogGameSpec[] = []
): { text: string; matchedVerbatim: boolean } {
  if (!responseText) return { text: '', matchedVerbatim: false };

  const segments = splitIntoLogicalSegments(responseText);
  const terms = gameTerms(game);
  const extracted: string[] = [];

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    let bestStart = -1;
    let bestEnd = -1;

    for (const term of terms) {
      const idx = lower.indexOf(term.toLowerCase());
      if (idx !== -1 && (bestStart === -1 || idx < bestStart)) {
        bestStart = idx;
        bestEnd = idx + term.length;
      }
    }

    if (bestStart === -1) continue;

    // Also avoid pulling text from another game earlier in the same inline sentence/row
    let sliceStart = 0;
    if (allCatalog.length > 0 && bestStart > 0) {
      const prefix = seg.slice(0, bestStart);
      for (const other of allCatalog) {
        if (other.key === game.key) continue;
        for (const oTerm of gameTerms(other)) {
          if (oTerm.length < 3) continue;
          const oIdx = prefix.toLowerCase().lastIndexOf(oTerm.toLowerCase());
          if (oIdx !== -1) {
            const sepMatch = prefix.slice(oIdx + oTerm.length).match(/[.!?·\n]/);
            if (sepMatch && sepMatch.index !== undefined) {
              const candidate = oIdx + oTerm.length + sepMatch.index + 1;
              if (candidate > sliceStart) sliceStart = candidate;
            }
          }
        }
      }
    }

    const sliceEnd =
      allCatalog.length > 0
        ? findOtherGameBoundaryIndex(seg, game, bestEnd, allCatalog)
        : seg.length;

    const clean = seg.slice(sliceStart, sliceEnd).trim();
    if (clean) extracted.push(clean);
  }

  if (extracted.length === 0) {
    return { text: '', matchedVerbatim: false };
  }

  return { text: extracted.join('\n'), matchedVerbatim: true };
}

function buildExcerptForGame(
  responseText: string,
  game: CatalogGameSpec,
  allCatalog: CatalogGameSpec[]
): string {
  const { text } = extractGameProximityText(responseText, game, allCatalog);
  const candidate = text.split('\n')[0]?.trim() || stripMarkdownToPlainText(responseText);
  return candidate.length > 180 ? `${candidate.slice(0, 177).trim()}…` : candidate;
}

function buildAxisReport(
  eligibleByModel: Map<string, { modelName: string; eligible: number; omitted: number }>,
  eligibleByGame: Map<string, { gameNameKo: string; mentions: number; omitted: number }>,
  eligibleTotal: number,
  omittedTotal: number,
  unmatchedSkipped: number,
  samples: OmissionEvidenceSample[]
): OmissionAxisReport {
  const byModel: ModelOmissionStat[] = Array.from(eligibleByModel.entries())
    .map(([modelId, stat]) => ({
      modelId,
      modelName: stat.modelName,
      eligibleResponses: stat.eligible,
      omittedResponses: stat.omitted,
      omittedRate: stat.eligible > 0 ? Number((stat.omitted / stat.eligible).toFixed(3)) : 0,
    }))
    .sort((a, b) => b.omittedRate - a.omittedRate || b.eligibleResponses - a.eligibleResponses);

  const byGame: GameOmissionStat[] = Array.from(eligibleByGame.entries())
    .map(([gameKey, stat]) => ({
      gameKey,
      gameNameKo: stat.gameNameKo,
      mentions: stat.mentions,
      omitted: stat.omitted,
      omittedRate: stat.mentions > 0 ? Number((stat.omitted / stat.mentions).toFixed(3)) : 0,
    }))
    .sort((a, b) => b.omitted - a.omitted || b.omittedRate - a.omittedRate);

  const totalMentions = byGame.reduce((acc, g) => acc + g.mentions, 0);
  const omittedMentions = byGame.reduce((acc, g) => acc + g.omitted, 0);

  return {
    eligibleResponses: eligibleTotal,
    omittedResponses: omittedTotal,
    omittedRate: eligibleTotal > 0 ? Number((omittedTotal / eligibleTotal).toFixed(3)) : 0,
    totalMentions,
    omittedMentions,
    mentionOmittedRate: totalMentions > 0 ? Number((omittedMentions / totalMentions).toFixed(3)) : 0,
    unmatchedSkipped,
    byModel,
    byGame,
    samples: samples.slice(0, 6),
  };
}

/**
 * Computes deterministic 8-week purchase-condition mention checks across real
 * GenRank AI responses using segment-isolated matching so caveats written for
 * one game never mask omissions for another game. Unmatched aliases are skipped
 * from denominators.
 */
export function analyzeEightWeekOmissions(
  archives: WeeklyQuestionArchive[],
  catalog: CatalogGameSpec[],
  questionSlug = PRIMARY_QUESTION_SLUG
): OmissionReport8w {
  const entityToGame = new Map<string, CatalogGameSpec>();
  for (const game of catalog) {
    for (const id of game.genrankEntityIds) {
      entityToGame.set(id, game);
    }
  }

  const weeks = archives.map((a) => a.weekStart).sort();
  const qUrl = buildGenRankQuestionUrl(questionSlug);

  let totalOkResponses = 0;

  let twoEligible = 0;
  let twoOmitted = 0;
  let twoUnmatched = 0;
  const twoByModel = new Map<string, { modelName: string; eligible: number; omitted: number }>();
  const twoByGame = new Map<string, { gameNameKo: string; mentions: number; omitted: number }>();
  const twoSamples: OmissionEvidenceSample[] = [];

  let oneCopyEligible = 0;
  let oneCopyOmitted = 0;
  let oneCopyUnmatched = 0;
  const oneCopyByModel = new Map<string, { modelName: string; eligible: number; omitted: number }>();
  const oneCopyByGame = new Map<string, { gameNameKo: string; mentions: number; omitted: number }>();
  const oneCopySamples: OmissionEvidenceSample[] = [];

  const sortedArchives = [...archives].sort((a, b) => b.weekStart.localeCompare(a.weekStart));

  for (const archive of sortedArchives) {
    for (const resp of archive.responses) {
      if (resp.status !== 'ok') continue;
      totalOkResponses++;

      const seenKeys = new Set<string>();
      const matchedGames: CatalogGameSpec[] = [];
      for (const id of resp.entityIds) {
        const g = entityToGame.get(id);
        if (g && !seenKeys.has(g.key)) {
          seenKeys.add(g.key);
          matchedGames.push(g);
        }
      }

      const twoPlayerGames = matchedGames.filter((g) => g.maxPlayers === 2);
      if (twoPlayerGames.length > 0) {
        const matchedTwoGames: Array<{ game: CatalogGameSpec; text: string }> = [];
        for (const g of twoPlayerGames) {
          const { text, matchedVerbatim } = extractGameProximityText(resp.responseText, g, catalog);
          if (!matchedVerbatim) {
            twoUnmatched++;
            continue;
          }
          matchedTwoGames.push({ game: g, text });
        }

        if (matchedTwoGames.length > 0) {
          twoEligible++;
          const modelStat = twoByModel.get(resp.modelId) ?? {
            modelName: resp.modelName,
            eligible: 0,
            omitted: 0,
          };
          modelStat.eligible++;

          const omittedGames: CatalogGameSpec[] = [];
          for (const { game: g, text } of matchedTwoGames) {
            const gStat = twoByGame.get(g.key) ?? {
              gameNameKo: g.displayNameKo,
              mentions: 0,
              omitted: 0,
            };
            gStat.mentions++;
            if (!TWO_PLAYER_MENTION_RE.test(text)) {
              gStat.omitted++;
              omittedGames.push(g);
            }
            twoByGame.set(g.key, gStat);
          }

          if (omittedGames.length > 0) {
            twoOmitted++;
            modelStat.omitted++;
            twoSamples.push({
              weekStart: archive.weekStart,
              modelId: resp.modelId,
              modelName: resp.modelName,
              gameKeys: omittedGames.map((g) => g.key),
              gameNames: omittedGames.map((g) => g.displayNameKo),
              excerpt: buildExcerptForGame(resp.responseText, omittedGames[0]!, catalog),
              genrankQuestionUrl: qUrl,
            });
          }
          twoByModel.set(resp.modelId, modelStat);
        }
      }

      const oneCopyGames = matchedGames.filter(
        (g) => g.inviteMode === 'FRIENDS_PASS' || g.inviteMode === 'REMOTE_PLAY_TOGETHER'
      );
      if (oneCopyGames.length > 0) {
        const matchedOneCopy: Array<{ game: CatalogGameSpec; text: string }> = [];
        for (const g of oneCopyGames) {
          const { text, matchedVerbatim } = extractGameProximityText(resp.responseText, g, catalog);
          if (!matchedVerbatim) {
            oneCopyUnmatched++;
            continue;
          }
          matchedOneCopy.push({ game: g, text });
        }

        if (matchedOneCopy.length > 0) {
          oneCopyEligible++;
          const modelStat = oneCopyByModel.get(resp.modelId) ?? {
            modelName: resp.modelName,
            eligible: 0,
            omitted: 0,
          };
          modelStat.eligible++;

          const omittedGames: CatalogGameSpec[] = [];
          for (const { game: g, text } of matchedOneCopy) {
            const gStat = oneCopyByGame.get(g.key) ?? {
              gameNameKo: g.displayNameKo,
              mentions: 0,
              omitted: 0,
            };
            gStat.mentions++;
            if (!FREE_INVITE_MENTION_RE.test(text)) {
              gStat.omitted++;
              omittedGames.push(g);
            }
            oneCopyByGame.set(g.key, gStat);
          }

          if (omittedGames.length > 0) {
            oneCopyOmitted++;
            modelStat.omitted++;
            oneCopySamples.push({
              weekStart: archive.weekStart,
              modelId: resp.modelId,
              modelName: resp.modelName,
              gameKeys: omittedGames.map((g) => g.key),
              gameNames: omittedGames.map((g) => g.displayNameKo),
              excerpt: buildExcerptForGame(resp.responseText, omittedGames[0]!, catalog),
              genrankQuestionUrl: qUrl,
            });
          }
          oneCopyByModel.set(resp.modelId, modelStat);
        }
      }
    }
  }

  return {
    weeksCount: weeks.length,
    weekRange: {
      from: weeks[0] ?? '',
      to: weeks[weeks.length - 1] ?? '',
    },
    totalOkResponses,
    twoPlayerLimit: buildAxisReport(
      twoByModel,
      twoByGame,
      twoEligible,
      twoOmitted,
      twoUnmatched,
      twoSamples
    ),
    freeInviteOption: buildAxisReport(
      oneCopyByModel,
      oneCopyByGame,
      oneCopyEligible,
      oneCopyOmitted,
      oneCopyUnmatched,
      oneCopySamples
    ),
  };
}
