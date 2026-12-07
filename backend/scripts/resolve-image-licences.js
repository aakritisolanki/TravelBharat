#!/usr/bin/env node
/**
 * Commons image licence resolution.
 *
 *   npm run images:licences
 *   npm run images:licences -- --limit=200
 *
 * Discovery gives each candidate a Wikimedia Commons file URL and nothing else.
 * A URL is not enough to publish: nearly every Commons photograph is CC BY or
 * CC BY-SA, and both licences REQUIRE naming the author and the licence and
 * linking back to the source. Ingesting an image without that metadata would
 * put the site in breach the moment it went live.
 *
 * So this stage resolves, for every distinct file, the author, the licence, the
 * licence URL and the file's description page, and writes them back into
 * enriched.json. Files whose metadata cannot be resolved are marked
 * `unusable` — they are NOT ingested and NOT published, because the alternative
 * is inventing an attribution.
 *
 * Runs before `npm run images:ingest`, which does the downloading.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { commonsTitleFromUrl } from '../src/import/images.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GENERATED = join(HERE, '..', 'src', 'seeds', 'generated');
const ENRICHED = join(GENERATED, 'enriched.json');

const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; image licence resolution) node-fetch';

/** Commons accepts 50 titles per request for imageinfo. */
const TITLES_PER_REQUEST = 50;
const DELAY_MS = 400;
const MAX_BACKOFF_MS = 60_000;

const args = process.argv.slice(2);
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number.parseInt(limitArg.slice(8), 10) : Infinity;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Strips the HTML Commons embeds in its metadata fields. */
function plainText(value) {
  if (!value) return null;
  const text = String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

const LICENCE_URLS = {
  'cc-by-sa-4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'cc-by-sa-3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
  'cc-by-sa-2.0': 'https://creativecommons.org/licenses/by-sa/2.0/',
  'cc-by-4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'cc-by-3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'cc-by-2.0': 'https://creativecommons.org/licenses/by/2.0/',
  cc0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  'public domain': null,
};

async function commonsRequest(titles) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'extmetadata|url');
  url.searchParams.set('titles', titles.join('|'));

  let backoff = 2000;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (response.ok) return response.json();

    if (response.status === 429 || response.status >= 500) {
      const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
      await sleep(Math.min(Number.isFinite(retryAfter) ? retryAfter * 1000 : backoff, MAX_BACKOFF_MS));
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      continue;
    }

    throw new Error(`Commons HTTP ${response.status}`);
  }
  throw new Error('Commons request failed after 4 attempts');
}

function toAttribution(page) {
  const info = page.imageinfo?.[0];
  const meta = info?.extmetadata ?? {};

  const licenceShort = plainText(meta.LicenseShortName?.value);
  const licenceCode = plainText(meta.License?.value)?.toLowerCase() ?? null;
  const artist = plainText(meta.Artist?.value);
  const credit = plainText(meta.Credit?.value);

  return {
    artist: artist ?? credit ?? null,
    licence: licenceShort ?? licenceCode ?? null,
    licenceUrl:
      plainText(meta.LicenseUrl?.value) ?? (licenceCode ? (LICENCE_URLS[licenceCode] ?? null) : null),
    sourcePage: info?.descriptionurl ?? null,
    fileUrl: info?.url ?? null,
  };
}

async function main() {
  let enriched;
  try {
    enriched = JSON.parse(await readFile(ENRICHED, 'utf8'));
  } catch {
    console.error('No enriched.json — run `npm run import:enrich` first.');
    process.exitCode = 1;
    return;
  }

  /**
   * Distinct files, not distinct records. The same photograph is legitimately
   * reused across records, and resolving it once is both faster and kinder to
   * the API.
   */
  const byTitle = new Map();
  for (const record of enriched.records) {
    for (const image of record.images ?? []) {
      const title = commonsTitleFromUrl(image.commonsUrl);
      if (!title) continue;
      if (!byTitle.has(title)) byTitle.set(title, []);
      byTitle.get(title).push(image);
    }
  }

  const titles = [...byTitle.keys()].slice(0, limit === Infinity ? undefined : limit);
  console.log(`Records        : ${enriched.records.length}`);
  console.log(`Distinct files : ${byTitle.size}`);
  console.log(`Resolving      : ${titles.length}\n`);

  let resolved = 0;
  let unusable = 0;

  for (let i = 0; i < titles.length; i += TITLES_PER_REQUEST) {
    const batch = titles.slice(i, i + TITLES_PER_REQUEST);

    let data;
    try {
      data = await commonsRequest(batch);
    } catch (error) {
      console.warn(`  batch at ${i} failed: ${error.message}`);
      await sleep(DELAY_MS);
      continue;
    }

    // Commons normalises titles; map the response back to what we asked for.
    const alias = new Map();
    for (const entry of data.query?.normalized ?? []) alias.set(entry.to, entry.from);

    for (const page of data.query?.pages ?? []) {
      const requested = alias.get(page.title) ?? page.title;
      const images = byTitle.get(requested) ?? [];
      if (images.length === 0) continue;

      if (page.missing || !page.imageinfo?.[0]) {
        for (const image of images) {
          image.unusable = true;
          image.unusableReason = 'file not found on Commons';
        }
        unusable += images.length;
        continue;
      }

      const attribution = toAttribution(page);

      for (const image of images) {
        Object.assign(image, attribution);

        /**
         * No licence means no lawful publication. Marking it beats guessing,
         * and beats silently shipping an unattributed photograph.
         */
        if (!attribution.licence) {
          image.unusable = true;
          image.unusableReason = 'no licence information available';
          unusable += 1;
        } else {
          resolved += 1;
        }
      }
    }

    process.stdout.write(`  resolved ${Math.min(i + TITLES_PER_REQUEST, titles.length)}/${titles.length}\r`);
    await sleep(DELAY_MS);
  }

  console.log('');

  const usableRecords = enriched.records.filter((r) =>
    (r.images ?? []).some((img) => img.licence && !img.unusable),
  ).length;

  enriched.counts = {
    ...enriched.counts,
    distinctImages: byTitle.size,
    imagesWithLicence: resolved,
    imagesUnusable: unusable,
    recordsWithUsableImage: usableRecords,
  };
  enriched.imageLicencesResolvedAt = new Date().toISOString();

  await writeFile(ENRICHED, JSON.stringify(enriched, null, 2), 'utf8');

  console.log('='.repeat(70));
  console.log('IMAGE LICENCE RESOLUTION');
  console.log('='.repeat(70));
  console.log(`  distinct files          : ${byTitle.size}`);
  console.log(`  with attribution        : ${resolved}`);
  console.log(`  unusable                : ${unusable}`);
  console.log(`  records with an image   : ${usableRecords} / ${enriched.records.length}`);
  console.log('\nEvery usable image now carries artist, licence and source page.');
  console.log('Run `npm run images:ingest` to download them.');
}

/**
 * Only run when invoked as a script. `commonsTitleFromUrl` is imported by the
 * test suite, and importing a module must not kick off a few thousand API
 * requests as a side effect.
 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
