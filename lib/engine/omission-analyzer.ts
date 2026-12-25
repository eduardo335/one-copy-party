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
  /2\s*인|2\s*명|두\s*명|둘이서|커플|연인|two[-\s]?player|2[-\s]?player/i;

const FREE_INVITE_MENTION_RE =
  /프렌즈\s*패스|friend['’]?s?\s*pass|리모트\s*플레이|remote\s*play|한\s*명만|1\s*명만|하나만\s*사|한\s*사람만|무료\s*초대|무료\s*합류/i;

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

/**
 * Extracts a localized proximity window (±260 chars or matching line) around a
 * specific game's name/alias inside a response so another game's note
 * ("It Takes Two is 2-player") doesn't mask an omission for Portal 2 / Overcooked! 2.
 */
export function extractGameProximityText(
  responseText: string,
  game: CatalogGameSpec
): { text: string; matchedVerbatim: boolean } {
  const plain = stripMarkdownToPlainText(responseText);
  const terms = [game.displayNameKo, game.displayNameEn, ...game.aliases]
    .map((t) => t.trim())
    .filter(Boolean);

  const lower = plain.toLowerCase();
  const spans: Array<{ start: number; end: number }> = [];

  for (const term of terms) {
    const tLow = term.toLowerCase();
    let idx = lower.indexOf(tLow);
    while (idx !== -1) {
      spans.push({ start: idx, end: idx + tLow.length });
      idx = lower.indexOf(tLow, idx + tLow.length);
    }
  }

  if (spans.length === 0) {
    return { text: plain, matchedVerbatim: false };
  }

  // Merge ±260 char windows around every mention of this game
  const windows = spans.map((s) => plain.slice(Math.max(0, s.start - 80), Math.min(plain.length, s.end + 260)));
  return { text: windows.join('\n'), matchedVerbatim: true };
}

function buildExcerptForGame(responseText: string, game: CatalogGameSpec): string {
  const plain = stripMarkdownToPlainText(responseText);
  const terms = [game.displayNameKo, game.displayNameEn, ...game.aliases];
  const lines = plain
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[:\-·\s]+$/.test(l));

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (terms.some((t) => t.trim() && lower.includes(t.trim().toLowerCase()))) {
      return line.length > 180 ? `${line.slice(0, 177).trim()}…` : line;
    }
  }
  return plain.length > 180 ? `${plain.slice(0, 177).trim()}…` : plain;
}

function buildAxisReport(
  eligibleByModel: Map<string, { modelName: string; eligible: number; omitted: number }>,
  eligibleByGame: Map<string, { gameNameKo: string; mentions: number; omitted: number }>,
  eligibleTotal: number,
  omittedTotal: number,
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

  return {
    eligibleResponses: eligibleTotal,
    omittedResponses: omittedTotal,
    omittedRate: eligibleTotal > 0 ? Number((omittedTotal / eligibleTotal).toFixed(3)) : 0,
    byModel,
    byGame,
    samples: samples.slice(0, 6),
  };
}

/**
 * Computes deterministic 8-week omission rates across actual GenRank AI responses
 * using per-game proximity windows so caveats written for one game never mask
 * missing caveats for another game in the same response.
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
  const twoByModel = new Map<string, { modelName: string; eligible: number; omitted: number }>();
  const twoByGame = new Map<string, { gameNameKo: string; mentions: number; omitted: number }>();
  const twoSamples: OmissionEvidenceSample[] = [];

  let oneCopyEligible = 0;
  let oneCopyOmitted = 0;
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
        twoEligible++;
        const modelStat = twoByModel.get(resp.modelId) ?? {
          modelName: resp.modelName,
          eligible: 0,
          omitted: 0,
        };
        modelStat.eligible++;

        const omittedGames: CatalogGameSpec[] = [];
        for (const g of twoPlayerGames) {
          const gStat = twoByGame.get(g.key) ?? {
            gameNameKo: g.displayNameKo,
            mentions: 0,
            omitted: 0,
          };
          gStat.mentions++;
          const { text } = extractGameProximityText(resp.responseText, g);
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
            excerpt: buildExcerptForGame(resp.responseText, omittedGames[0]!),
            genrankQuestionUrl: qUrl,
          });
        }
        twoByModel.set(resp.modelId, modelStat);
      }

      const oneCopyGames = matchedGames.filter(
        (g) => g.inviteMode === 'FRIENDS_PASS' || g.inviteMode === 'REMOTE_PLAY_TOGETHER'
      );
      if (oneCopyGames.length > 0) {
        oneCopyEligible++;
        const modelStat = oneCopyByModel.get(resp.modelId) ?? {
          modelName: resp.modelName,
          eligible: 0,
          omitted: 0,
        };
        modelStat.eligible++;

        const omittedGames: CatalogGameSpec[] = [];
        for (const g of oneCopyGames) {
          const gStat = oneCopyByGame.get(g.key) ?? {
            gameNameKo: g.displayNameKo,
            mentions: 0,
            omitted: 0,
          };
          gStat.mentions++;
          const { text } = extractGameProximityText(resp.responseText, g);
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
            excerpt: buildExcerptForGame(resp.responseText, omittedGames[0]!),
            genrankQuestionUrl: qUrl,
          });
        }
        oneCopyByModel.set(resp.modelId, modelStat);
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
    twoPlayerLimit: buildAxisReport(twoByModel, twoByGame, twoEligible, twoOmitted, twoSamples),
    freeInviteOption: buildAxisReport(
      oneCopyByModel,
      oneCopyByGame,
      oneCopyEligible,
      oneCopyOmitted,
      oneCopySamples
    ),
  };
}
