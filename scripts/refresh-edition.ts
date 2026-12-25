import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { get, put } from '@vercel/blob';
import {
  buildGenRankCategoryUrl,
  buildGenRankEntityUrl,
  buildGenRankQuestionUrl,
  buildSteamStoreUrl,
  CATEGORY_KEY,
  formatModelName,
  LOW_SPEC_QUESTION_SLUG,
  PRIMARY_QUESTION_SLUG,
  STEAM_GAME_CATALOG,
} from '../lib/catalog/steam-mapping';
import { analyzeEightWeekOmissions } from '../lib/engine/omission-analyzer';
import { createGenRankClient, GenRankApiError } from '../lib/genrank/client';
import { fetchSteamStoreSnapshot } from '../lib/steam/store-client';
import {
  getEditionBundlePath,
  isValidEditionRev,
  LATEST_POINTER_PATH,
} from '../lib/storage/blob-loader';
import {
  compareEditionRevs,
  readLocalPointerSafe,
  sanitizeCliErrorLabel,
  writeFileAtomicReplace,
} from '../lib/storage/refresh-helpers';
import type {
  CatalogGameSpec,
  EnrichedGameRecord,
  LatestPointer,
  PartyEditionBundle,
  WeeklyQuestionArchive,
  WeeklyRawResponse,
} from '../lib/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(projectRoot, '..');

function stripQuotes(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function loadEnvMap(filePath: string): Record<string, string> {
  if (!fsSync.existsSync(filePath)) return {};
  const map: Record<string, string> = {};
  for (const rawLine of fsSync.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    map[line.slice(0, eq).trim()] = stripQuotes(line.slice(eq + 1));
  }
  return map;
}

function resolveEnvVar(names: string[]): string {
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim()) return v.trim();
  }
  for (const f of [
    path.join(projectRoot, '.env.local'),
    path.join(projectRoot, '.env'),
    path.join(workspaceRoot, '.env.local'),
    path.join(workspaceRoot, '.env'),
  ]) {
    const map = loadEnvMap(f);
    for (const n of names) {
      const v = map[n];
      if (v && v.trim()) return v.trim();
    }
  }
  return '';
}

function parseArg(prefix: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(',')}}`;
}

function semanticSignature(bundle: PartyEditionBundle): string {
  const { publishedAt: _p, ...rest } = bundle;
  void _p;
  return stableStringify(rest);
}

async function fetchWithRetryOnce<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof GenRankApiError && err.status === 429 && err.retryAfterSeconds !== null) {
      if (err.retryAfterSeconds <= 65) {
        console.log(`[retry] ${label} hit 429, waiting ${err.retryAfterSeconds}s...`);
        await sleep((err.retryAfterSeconds + 1) * 1000);
        return await fn();
      }
    }
    throw err;
  }
}

async function publishLocal(bundle: PartyEditionBundle, allowRegress: boolean) {
  const root = path.join(projectRoot, '.local-blob');
  const bundlePath = path.join(root, getEditionBundlePath(bundle.editionRev));
  const pointerPath = path.join(root, LATEST_POINTER_PATH);
  let effectivePublishedAt = bundle.publishedAt;

  await fs.mkdir(path.dirname(bundlePath), { recursive: true });
  const tempPath = `${bundlePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(bundle, null, 2), 'utf8');
    try {
      await fs.link(tempPath, bundlePath);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
        const existing = JSON.parse(await fs.readFile(bundlePath, 'utf8')) as PartyEditionBundle;
        if (semanticSignature(existing) !== semanticSignature(bundle)) {
          throw new Error(
            `Edition ${bundle.editionRev} already exists with different content. Use --revision=r2.`
          );
        }
        effectivePublishedAt = existing.publishedAt;
        console.log(`Reusing identical local edition ${bundle.editionRev} (publishedAt=${effectivePublishedAt}).`);
      } else {
        throw err;
      }
    }
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => {});
  }

  const { pointer: existingPointer, corrupted } = await readLocalPointerSafe(pointerPath);
  if (corrupted) console.warn('Corrupted local latest.json detected — recovering atomically.');
  if (
    existingPointer &&
    !allowRegress &&
    compareEditionRevs(bundle.editionRev, existingPointer.editionRev) < 0
  ) {
    console.log(`Kept newer local pointer ${existingPointer.editionRev}.`);
    return;
  }

  const pointer: LatestPointer = {
    editionRev: bundle.editionRev,
    categoryKey: bundle.categoryKey,
    publishedAt: effectivePublishedAt,
    latestWeekStart: bundle.latestWeekStart,
  };
  await writeFileAtomicReplace(pointerPath, JSON.stringify(pointer, null, 2));
  console.log(`Published locally: ${bundlePath}`);
  console.log(`Updated pointer:   ${pointerPath} -> ${pointer.editionRev}`);
}

async function publishBlob(
  bundle: PartyEditionBundle,
  blobToken: string,
  allowRegress: boolean,
  keepNewerPointer: boolean
) {
  const bundlePathname = getEditionBundlePath(bundle.editionRev);
  let effectivePublishedAt = bundle.publishedAt;

  const existing = await get(bundlePathname, {
    access: 'private',
    useCache: false,
    token: blobToken,
  });

  if (existing && existing.statusCode === 200 && existing.stream) {
    const existingBundle = JSON.parse(await new Response(existing.stream).text()) as PartyEditionBundle;
    if (semanticSignature(existingBundle) !== semanticSignature(bundle)) {
      throw new Error(
        `Private Blob edition ${bundle.editionRev} exists with different content. Use --revision=r2.`
      );
    }
    effectivePublishedAt = existingBundle.publishedAt;
    console.log(`Reusing identical Private Blob edition ${bundle.editionRev}.`);
  } else {
    await put(bundlePathname, JSON.stringify(bundle), {
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: false,
      token: blobToken,
    });
    const verify = await get(bundlePathname, {
      access: 'private',
      useCache: false,
      token: blobToken,
    });
    if (!verify || verify.statusCode !== 200 || !verify.stream) {
      throw new Error(`Private Blob read-back failed for ${bundlePathname}`);
    }
    const verified = JSON.parse(await new Response(verify.stream).text()) as PartyEditionBundle;
    if (verified.editionRev !== bundle.editionRev) {
      throw new Error('Private Blob bundle read-back mismatch.');
    }
  }

  const currentPointerRes = await get(LATEST_POINTER_PATH, {
    access: 'private',
    useCache: false,
    token: blobToken,
  });
  let currentEtag: string | undefined;
  if (currentPointerRes && currentPointerRes.statusCode === 200 && currentPointerRes.stream) {
    currentEtag = currentPointerRes.blob.etag;
    const currentPointer = JSON.parse(
      await new Response(currentPointerRes.stream).text()
    ) as LatestPointer;
    if (!allowRegress && compareEditionRevs(bundle.editionRev, currentPointer.editionRev) < 0) {
      if (keepNewerPointer) {
        console.log(`Archive ${bundle.editionRev} uploaded; kept newer pointer -> ${currentPointer.editionRev}.`);
        return;
      }
      throw new Error(`Refusing to regress latest.json from ${currentPointer.editionRev} to ${bundle.editionRev}.`);
    }
  }

  const pointer: LatestPointer = {
    editionRev: bundle.editionRev,
    categoryKey: bundle.categoryKey,
    publishedAt: effectivePublishedAt,
    latestWeekStart: bundle.latestWeekStart,
  };
  await put(LATEST_POINTER_PATH, JSON.stringify(pointer), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: Boolean(currentEtag),
    ...(currentEtag ? { ifMatch: currentEtag } : {}),
    token: blobToken,
  });
  console.log(`Published to Vercel Private Blob: ${bundlePathname}`);
  console.log(`Updated pointer: ${LATEST_POINTER_PATH} -> ${pointer.editionRev}`);
}

async function loadLocalArchive(editionRev: string): Promise<PartyEditionBundle> {
  if (!isValidEditionRev(editionRev)) throw new Error(`Invalid --from-local format: ${editionRev}`);
  const bundlePath = path.join(projectRoot, '.local-blob', getEditionBundlePath(editionRev));
  const raw = await fs.readFile(bundlePath, 'utf8');
  const bundle = JSON.parse(raw) as PartyEditionBundle;
  if (bundle.editionRev !== editionRev || !Array.isArray(bundle.games) || bundle.games.length === 0) {
    throw new Error(`Local archive ${editionRev} failed validation.`);
  }
  return bundle;
}

async function main() {
  const target = parseArg('--target=', 'local');
  const revisionSuffix = parseArg('--revision=', 'r1');
  const fromLocal = parseArg('--from-local=', '');
  const allowRegress = hasFlag('--force');

  if (target !== 'local' && target !== 'blob') {
    throw new Error(`Invalid --target=${target}`);
  }
  if (!/^r\d+$/.test(revisionSuffix)) {
    throw new Error(`Invalid --revision=${revisionSuffix}`);
  }

  const blobToken = target === 'blob' ? resolveEnvVar(['BLOB_READ_WRITE_TOKEN']) : '';
  if (target === 'blob' && !blobToken) {
    throw new Error('BLOB_READ_WRITE_TOKEN is required for --target=blob.');
  }

  if (fromLocal) {
    if (target !== 'blob') throw new Error('--from-local requires --target=blob.');
    const localBundle = await loadLocalArchive(fromLocal);
    console.log(`Promoting local archive ${fromLocal} (${localBundle.games.length} games) -> Vercel Private Blob...`);
    await publishBlob(localBundle, blobToken, allowRegress, !allowRegress);
    return;
  }

  const apiKey = resolveEnvVar(['GENRANK_API_KEY', 'GenRank_API_KEY']);
  if (!apiKey) {
    throw new Error('GENRANK_API_KEY / GenRank_API_KEY not found in env or .env files.');
  }

  const client = createGenRankClient({ apiKey, timeoutMs: 12000 });

  console.log('[1/4] Fetching /runs (8 completed national Korean weeks)...');
  const runsRes = await fetchWithRetryOnce('runs', () => client.getRuns(8));
  if (runsRes.isStale) throw new Error('Publish BLOCKED: /runs returned X-GenRank-Stale.');
  const completedWeeks = runsRes.data.runs
    .filter((r) => r.status === 'completed' && r.scope === 'national')
    .map((r) => r.week_start)
    .slice(0, 8);
  if (completedWeeks.length === 0) throw new Error('No completed national runs found.');
  const latestWeek = completedWeeks[0]!;
  console.log(`      weeks=${completedWeeks.length} (${completedWeeks[completedWeeks.length - 1]}..${latestWeek})`);
  await sleep(300);

  console.log(`[2/4] Fetching /categories/${CATEGORY_KEY}/matrix (limit=30)...`);
  const matrixRes = await fetchWithRetryOnce('matrix', () =>
    client.getCategoryMatrix(CATEGORY_KEY, 30)
  );
  if (matrixRes.isStale) throw new Error('Publish BLOCKED: /matrix returned X-GenRank-Stale.');
  if (matrixRes.data.window.to_week !== latestWeek) {
    throw new Error(`Publish BLOCKED: matrix.window.to_week=${matrixRes.data.window.to_week} != latestWeek=${latestWeek}`);
  }
  await sleep(300);

  console.log(`[3/4] Fetching 8 weeks of ${PRIMARY_QUESTION_SLUG} + latest ${LOW_SPEC_QUESTION_SLUG}...`);
  const weeklyArchives: WeeklyQuestionArchive[] = [];
  let primaryQuestionText = '';
  let methodologyVersion = '';

  // Map slug -> catalog spec so entities not pre-listed by UUID can still attach cleanly
  const slugToSpec = new Map<string, CatalogGameSpec>();
  const runtimeCatalog: CatalogGameSpec[] = STEAM_GAME_CATALOG.map((g) => ({
    ...g,
    genrankEntityIds: [...g.genrankEntityIds],
  }));
  for (const g of runtimeCatalog) {
    slugToSpec.set(g.genrankPrimarySlug.toLowerCase(), g);
  }
  const idToSpec = new Map<string, CatalogGameSpec>();
  for (const g of runtimeCatalog) {
    for (const id of g.genrankEntityIds) idToSpec.set(id, g);
  }

  for (const week of completedWeeks) {
    const qRes = await fetchWithRetryOnce(`primary:${week}`, () =>
      client.getQuestionResults(PRIMARY_QUESTION_SLUG, week)
    );
    if (qRes.isStale) throw new Error(`Publish BLOCKED: ${PRIMARY_QUESTION_SLUG} (${week}) returned X-GenRank-Stale.`);
    if (qRes.data.week_start !== week) {
      throw new Error(`Publish BLOCKED: week mismatch ${qRes.data.week_start} != ${week}`);
    }
    if (week === latestWeek) {
      primaryQuestionText = qRes.data.question.text;
      methodologyVersion = qRes.data.methodology_version;
    }

    const modelNameMap = new Map(qRes.data.models.map((m) => [m.model_id, m.name]));
    const normalized: WeeklyRawResponse[] = qRes.data.responses.map((resp) => {
      for (const e of resp.entities) {
        if (!idToSpec.has(e.id)) {
          const hit = slugToSpec.get((e.slug || '').toLowerCase());
          if (hit) {
            hit.genrankEntityIds.push(e.id);
            idToSpec.set(e.id, hit);
          }
        }
      }
      return {
        weekStart: resp.week_start || week,
        modelId: resp.model_id,
        modelName: formatModelName(resp.model_id, modelNameMap.get(resp.model_id)),
        status: resp.status,
        responseText: resp.response_text ?? '',
        entityIds: resp.entities.map((e) => e.id),
        citations: (resp.citations ?? [])
          .filter((c) => typeof c.url === 'string' && c.url.startsWith('https://'))
          .slice(0, 8)
          .map((c) => ({
            url: c.url,
            domain: c.domain || '',
            title: c.title || c.domain || '',
          })),
      };
    });

    weeklyArchives.push({ weekStart: week, responses: normalized });
    console.log(`      week=${week} ok=${normalized.filter((r) => r.status === 'ok').length}/${normalized.length}`);
    await sleep(300);
  }

  const lowSpecRes = await fetchWithRetryOnce(`lowspec:${latestWeek}`, () =>
    client.getQuestionResults(LOW_SPEC_QUESTION_SLUG, latestWeek)
  );
  if (lowSpecRes.isStale) throw new Error('Publish BLOCKED: low-spec question returned X-GenRank-Stale.');
  const lowSpecOk = lowSpecRes.data.responses.filter((r) => r.status === 'ok');
  const lowSpecEntityIds = new Set<string>();
  for (const r of lowSpecOk) {
    for (const e of r.entities) lowSpecEntityIds.add(e.id);
  }
  const lowSpecMatchedKeys = runtimeCatalog
    .filter((g) => g.genrankEntityIds.some((id) => lowSpecEntityIds.has(id)))
    .map((g) => g.key);

  console.log(`[4/4] Fetching live Steam Store KRW prices & categories for ${runtimeCatalog.length} games...`);
  const matrixById = new Map(matrixRes.data.rows.map((r) => [r.id, r]));

  // Aggregate 8-week and latest-week GenRank mention counts
  const weeksByKey = new Map<string, Set<string>>();
  const total8wByKey = new Map<string, number>();
  const latestCountByKey = new Map<string, number>();
  const latestModelsByKey = new Map<string, string[]>();

  for (const arch of weeklyArchives) {
    for (const resp of arch.responses) {
      if (resp.status !== 'ok') continue;
      const hitKeys = new Set<string>();
      for (const id of resp.entityIds) {
        const spec = idToSpec.get(id);
        if (spec) hitKeys.add(spec.key);
      }
      for (const k of hitKeys) {
        const ws = weeksByKey.get(k) ?? new Set<string>();
        ws.add(arch.weekStart);
        weeksByKey.set(k, ws);
        total8wByKey.set(k, (total8wByKey.get(k) ?? 0) + 1);
        if (arch.weekStart === latestWeek) {
          latestCountByKey.set(k, (latestCountByKey.get(k) ?? 0) + 1);
          const ms = latestModelsByKey.get(k) ?? [];
          ms.push(resp.modelName);
          latestModelsByKey.set(k, ms);
        }
      }
    }
  }

  const enrichedGames: EnrichedGameRecord[] = [];
  for (const spec of runtimeCatalog) {
    const snap = await fetchSteamStoreSnapshot(spec.steamAppId);
    if (!snap) {
      throw new Error(`Steam Store API returned no data for ${spec.key} (${spec.steamAppId}).`);
    }
    const matrixRow = spec.genrankEntityIds.map((id) => matrixById.get(id)).find(Boolean);
    enrichedGames.push({
      ...spec,
      genrankUrl: buildGenRankEntityUrl(spec.genrankPrimarySlug),
      steamStoreUrl: buildSteamStoreUrl(spec.steamAppId),
      weeksMentioned: weeksByKey.get(spec.key)?.size ?? 0,
      totalMentions8w: total8wByKey.get(spec.key) ?? 0,
      latestWeekMentions: latestCountByKey.get(spec.key) ?? 0,
      latestWeekModels: latestModelsByKey.get(spec.key) ?? [],
      matrixRank4w: matrixRow?.rank ?? null,
      matrixMentions4w: matrixRow?.total.mentions ?? null,
      matrixTrials4w: matrixRow?.total.trials ?? null,
      isLowSpecRecommended: lowSpecMatchedKeys.includes(spec.key),
      steam: snap,
    });
    console.log(
      `      ${spec.displayNameKo.padEnd(14)} | ₩${String(snap.priceKrw).padStart(6)} | RPT=${String(snap.steamHasRemotePlay).padEnd(5)} | 8w=${String(total8wByKey.get(spec.key) ?? 0).padStart(2)} | latest=${latestCountByKey.get(spec.key) ?? 0}`
    );
    await sleep(220);
  }

  // Sort by latest week mentions desc, then 8-week mentions desc
  enrichedGames.sort(
    (a, b) =>
      b.latestWeekMentions - a.latestWeekMentions ||
      b.totalMentions8w - a.totalMentions8w ||
      a.steam.priceKrw - b.steam.priceKrw
  );

  const omissionReport = analyzeEightWeekOmissions(
    weeklyArchives,
    runtimeCatalog,
    PRIMARY_QUESTION_SLUG
  );

  const latestArchive = weeklyArchives.find((a) => a.weekStart === latestWeek)!;
  const editionRev = `${latestWeek}-${revisionSuffix}`;

  const bundle: PartyEditionBundle = {
    schemaVersion: '1.0.0',
    editionRev,
    categoryKey: CATEGORY_KEY,
    categoryNameKo: matrixRes.data.category.name_ko || 'PC 게임',
    primaryQuestionSlug: PRIMARY_QUESTION_SLUG,
    primaryQuestionText,
    primaryQuestionUrl: buildGenRankQuestionUrl(PRIMARY_QUESTION_SLUG),
    lowSpecQuestionSlug: LOW_SPEC_QUESTION_SLUG,
    lowSpecQuestionText: lowSpecRes.data.question.text,
    lowSpecQuestionUrl: buildGenRankQuestionUrl(LOW_SPEC_QUESTION_SLUG),
    genrankCategoryUrl: buildGenRankCategoryUrl(CATEGORY_KEY),
    latestWeekStart: latestWeek,
    methodologyVersion,
    publishedAt: new Date().toISOString(),
    matrixWindow: {
      fromWeek: matrixRes.data.window.from_week,
      toWeek: matrixRes.data.window.to_week,
    },
    games: enrichedGames,
    omissionReport,
    latestWeekResponses: latestArchive.responses,
    lowSpecSummary: {
      weekStart: latestWeek,
      totalOkResponses: lowSpecOk.length,
      matchedGameKeys: lowSpecMatchedKeys,
    },
  };

  console.log('\n=== 8-WEEK OMISSION REPORT ===');
  console.log(
    `2-player limit omitted: ${omissionReport.twoPlayerLimit.omittedResponses}/${omissionReport.twoPlayerLimit.eligibleResponses} (${Math.round(omissionReport.twoPlayerLimit.omittedRate * 100)}%)`
  );
  console.log(
    `1-copy free invite omitted: ${omissionReport.freeInviteOption.omittedResponses}/${omissionReport.freeInviteOption.eligibleResponses} (${Math.round(omissionReport.freeInviteOption.omittedRate * 100)}%)`
  );
  console.log(`Low-spec overlap (${lowSpecMatchedKeys.length}): ${lowSpecMatchedKeys.join(', ')}`);

  if (target === 'local') {
    await publishLocal(bundle, allowRegress);
  } else {
    await publishBlob(bundle, blobToken, allowRegress, false);
  }
}

main().catch((err) => {
  console.error('Refresh failed:', sanitizeCliErrorLabel(err));
  process.exit(1);
});
