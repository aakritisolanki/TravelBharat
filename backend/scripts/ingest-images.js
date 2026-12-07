/**
 * Image ingestion.
 *
 * Downloads every source image once, stores it under our own control, and
 * writes a URL map the seed script uses. This is what moves image fetching
 * from request time to build time, which is the actual fix for the 429s.
 *
 *   npm run images:ingest              ingest everything not already stored
 *   npm run images:ingest -- --limit=20   ingest a sample
 *   npm run images:ingest -- --retry-failed
 *
 * Deliberately SEQUENTIAL with a delay between requests. Parallelism is what
 * triggers the rate limiter in the first place — measured, 12 concurrent
 * requests to upload.wikimedia.org returned 8 rejections. Ingestion is a
 * one-off cost, so slow and reliable beats fast and throttled.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(HERE, '..', 'src', 'seeds', 'data');
const GENERATED_DIR = join(HERE, '..', 'src', 'seeds', 'generated');
const MAP_PATH = join(DATA_DIR, 'image-map.json');

const { ingestImageFromUrl, ImageRejected, activeDriverName } = await import(
  '../src/services/storage.service.js'
);
const { cleanImageUrl } = await import('../src/import/images.js');

/** Polite spacing between upstream requests. */
const BASE_DELAY_MS = 350;
/** Backoff ceiling, so a sustained block does not stall for hours. */
const MAX_BACKOFF_MS = 60_000;

const args = process.argv.slice(2);
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number.parseInt(limitArg.slice(8), 10) : Infinity;
const retryFailed = args.includes('--retry-failed');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * Every distinct source URL across the image cache, with the metadata that
 * must survive ingestion. Deduplicated: the same photograph can legitimately
 * appear on more than one destination.
 */
async function collectSources() {
  const cache = await loadJson(join(DATA_DIR, 'images.json'), { destinations: {} });
  const byUrl = new Map();

  const add = (url, image, usedBy) => {
    // Shared normaliser: strips tracking parameters and upgrades Wikimedia's
    // canonical http P18 URLs to https, which the storage driver requires.
    const clean = cleanImageUrl(url);
    if (!clean) return;

    if (!byUrl.has(clean)) {
      byUrl.set(clean, {
        sourceUrl: clean,
        artist: image.artist ?? null,
        licence: image.licence ?? null,
        licenceUrl: image.licenceUrl ?? null,
        sourcePage: image.sourcePage ?? null,
        usedBy: [],
      });
    }
    byUrl.get(clean).usedBy.push(usedBy);
  };

  // The 62 hand-written destinations.
  for (const [slug, entry] of Object.entries(cache.destinations ?? {})) {
    for (const image of entry.images ?? []) add(image.url, image, slug);
  }

  /**
   * The imported candidates, whose licences were resolved by
   * `npm run images:licences`.
   *
   * Anything marked `unusable` is skipped deliberately: those are files whose
   * author or licence could not be established, and downloading them would only
   * make it easier to publish an unattributed photograph later. A missing image
   * is recoverable; an unattributed one is a licence breach.
   */
  const enriched = await loadJson(join(GENERATED_DIR, 'enriched.json'), { records: [] });
  let skippedUnusable = 0;

  for (const record of enriched.records ?? []) {
    const id = record.externalIds?.wikidata ?? record.name;
    for (const image of record.images ?? []) {
      if (image.unusable || !image.licence) {
        skippedUnusable += 1;
        continue;
      }
      add(image.commonsUrl, image, id);
    }
  }

  if (skippedUnusable > 0) {
    console.log(`  skipped (no established licence): ${skippedUnusable}`);
  }

  return [...byUrl.values()];
}

async function main() {
  console.log(`Image ingestion — driver: ${activeDriverName()}`);

  const sources = await collectSources();
  const map = await loadJson(MAP_PATH, { generatedAt: null, images: {}, failures: {} });

  const pending = sources.filter((source) => {
    if (map.images[source.sourceUrl]) return false; // already ingested
    if (map.failures[source.sourceUrl] && !retryFailed) return false;
    return true;
  });

  const queue = pending.slice(0, limit);

  console.log(`  distinct source images : ${sources.length}`);
  console.log(`  already ingested       : ${Object.keys(map.images).length}`);
  console.log(`  previously failed      : ${Object.keys(map.failures).length}${retryFailed ? ' (retrying)' : ' (skipped; use --retry-failed)'}`);
  console.log(`  to process now         : ${queue.length}\n`);

  if (queue.length === 0) {
    console.log('Nothing to do.');
    return;
  }

  let stored = 0;
  let reused = 0;
  let rejected = 0;
  let failed = 0;
  let bytes = 0;
  let backoff = BASE_DELAY_MS;

  for (const [index, source] of queue.entries()) {
    const label = `[${index + 1}/${queue.length}]`;
    let attempt = 0;

    // Retry only for transient conditions. A rejection is a decision, not a
    // hiccup, and retrying it would just waste upstream capacity.
    for (;;) {
      attempt += 1;
      try {
        const result = await ingestImageFromUrl(source.sourceUrl);

        map.images[source.sourceUrl] = {
          url: result.url,
          storageKey: result.storageKey,
          bytes: result.bytes,
          contentType: result.contentType,
          // Licence metadata travels with the stored copy — rehosting a
          // CC image without attribution would breach the licence.
          artist: source.artist,
          licence: source.licence,
          sourcePage: source.sourcePage,
          sourceUrl: source.sourceUrl,
          ingestedAt: new Date().toISOString(),
        };
        delete map.failures[source.sourceUrl];

        if (result.reused) reused += 1;
        else {
          stored += 1;
          bytes += result.bytes;
        }

        console.log(
          `${label} ${result.reused ? 'reused' : 'stored'}  ${Math.round(result.bytes / 1024)}KB  ${source.sourceUrl.slice(-58)}`,
        );
        backoff = BASE_DELAY_MS; // recovered
        break;
      } catch (error) {
        if (error instanceof ImageRejected) {
          map.failures[source.sourceUrl] = { reason: error.message, permanent: true };
          rejected += 1;
          console.log(`${label} REJECTED  ${error.message}`);
          break;
        }

        if (error.rateLimited && attempt <= 5) {
          // Exponential backoff, honouring Retry-After when the server sends it.
          const wait = error.retryAfter
            ? error.retryAfter * 1000
            : Math.min(backoff * 2 ** attempt, MAX_BACKOFF_MS);
          console.log(`${label} rate limited — waiting ${Math.round(wait / 1000)}s (attempt ${attempt})`);
          await sleep(wait);
          backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
          continue;
        }

        if (attempt <= 3) {
          await sleep(2000 * attempt);
          continue;
        }

        map.failures[source.sourceUrl] = { reason: error.message, permanent: false };
        failed += 1;
        console.log(`${label} FAILED  ${error.message}`);
        break;
      }
    }

    await sleep(BASE_DELAY_MS);
  }

  map.generatedAt = new Date().toISOString();
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(MAP_PATH, `${JSON.stringify(map, null, 2)}\n`, 'utf8');

  console.log(`\n${'='.repeat(60)}`);
  console.log(`  stored      : ${stored} (${Math.round(bytes / 1024 / 1024)}MB)`);
  console.log(`  reused      : ${reused}`);
  console.log(`  rejected    : ${rejected}`);
  console.log(`  failed      : ${failed} (retry with --retry-failed)`);
  console.log(`  mapped total: ${Object.keys(map.images).length}/${sources.length}`);
  console.log(`\nWritten to ${MAP_PATH}`);
  console.log('Re-run `npm run seed` so destinations use the ingested URLs.');
}

main().catch((error) => {
  console.error('Ingestion failed:', error);
  process.exit(1);
});
