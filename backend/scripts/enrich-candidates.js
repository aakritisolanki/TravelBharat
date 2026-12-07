#!/usr/bin/env node
/**
 * Candidate enrichment (Tier 3).
 *
 *   npm run import:enrich
 *   npm run import:enrich -- --limit=50     work on a sample while iterating
 *   npm run import:enrich -- --resume       skip candidates already enriched
 *
 * Fills in the two fields the discovery pipeline deliberately leaves null —
 * description and images — for every curated candidate, then writes
 * `enriched.json`.
 *
 * WHAT IT WILL NOT DO
 * It does not write prose. Every description is the opening of the entity's own
 * English Wikipedia article, stored verbatim with its source URL, licence and
 * retrieval date. Where no article extract exists the field stays null and the
 * record is flagged for human authoring. Inventing a paragraph of plausible
 * travel copy would be indistinguishable from real content to a reader and is
 * exactly the fabrication the brief forbids.
 *
 * LICENSING
 * Wikipedia text is CC BY-SA 4.0 and Commons images carry their own individual
 * licences. Both require attribution, so `descriptionSource` and each image's
 * `artist` / `licence` / `sourcePage` travel with the record and are not
 * optional metadata to be dropped at import.
 *
 * RATE LIMITS
 * The MediaWiki action API accepts up to 20 titles per request, so descriptions
 * cost one request per 20 records rather than one each. Requests are sequential
 * with a delay, and a 429 backs off rather than retrying immediately — the same
 * discipline that fixed the image 429s.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dedupeImages } from '../src/import/images.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GENERATED = join(HERE, '..', 'src', 'seeds', 'generated');

const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; tourism catalogue enrichment) node-fetch';

/** Titles per action-API request. 20 is the documented ceiling for extracts. */
const TITLES_PER_REQUEST = 20;
/** Polite spacing between requests. */
const DELAY_MS = 400;
const MAX_BACKOFF_MS = 60_000;

const args = process.argv.slice(2);
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number.parseInt(limitArg.slice(8), 10) : Infinity;
const resume = args.includes('--resume');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Article title from a Wikipedia URL, undoing percent-encoding. */
function titleFromUrl(url) {
  if (!url) return null;
  try {
    const path = new URL(url).pathname;
    const raw = path.replace(/^\/wiki\//, '');
    return raw ? decodeURIComponent(raw).replace(/_/g, ' ') : null;
  } catch {
    return null;
  }
}

async function apiRequest(params) {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  let backoff = 2000;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });

    if (response.ok) return response.json();

    if (response.status === 429 || response.status >= 500) {
      // Honour the server's own guidance when it gives any.
      const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
      const wait = Number.isFinite(retryAfter) ? retryAfter * 1000 : backoff;
      await sleep(Math.min(wait, MAX_BACKOFF_MS));
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      continue;
    }

    throw new Error(`Wikipedia HTTP ${response.status}`);
  }

  throw new Error('Wikipedia request failed after 4 attempts');
}

/**
 * Lead extracts plus image metadata for a batch of article titles.
 *
 * `exintro` + `explaintext` returns the lead section as plain text, which is
 * the encyclopaedic summary of the place — not marketing copy, and factual
 * enough to publish with attribution.
 */
async function fetchArticleData(titles) {
  const data = await apiRequest({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'extracts|pageimages|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsectionformat: 'plain',
    piprop: 'original',
    titles: titles.join('|'),
    redirects: '1',
  });

  const byTitle = new Map();

  /**
   * Redirects and normalisations must be followed back to the title we asked
   * for, otherwise a renamed article silently produces no description.
   */
  const alias = new Map();
  for (const entry of data.query?.normalized ?? []) alias.set(entry.to, entry.from);
  for (const entry of data.query?.redirects ?? []) {
    alias.set(entry.to, alias.get(entry.from) ?? entry.from);
  }

  for (const page of data.query?.pages ?? []) {
    if (page.missing) continue;
    const requested = alias.get(page.title) ?? page.title;
    byTitle.set(requested, {
      title: page.title,
      extract: page.extract?.trim() || null,
      canonicalUrl: page.canonicalurl ?? null,
      originalImage: page.original?.source ?? null,
    });
  }

  return byTitle;
}

/**
 * First sentence or two, for the card summary.
 *
 * Truncation is at a sentence boundary, never mid-word: a description ending
 * "...built by the Chola dynasty in the ele" reads as broken data.
 */
function toShortDescription(extract, maxLength = 220) {
  if (!extract) return null;
  const collapsed = extract.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;

  const sentences = collapsed.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = '';
  for (const sentence of sentences) {
    if ((out + sentence).length > maxLength) break;
    out += sentence;
  }

  return out.trim() || `${collapsed.slice(0, collapsed.lastIndexOf(' ', maxLength))}…`;
}

/** Full description, capped so one enormous lead cannot dominate a page. */
function toDescription(extract, maxLength = 2000) {
  if (!extract) return null;
  const collapsed = extract.replace(/\n{3,}/g, '\n\n').trim();
  if (collapsed.length <= maxLength) return collapsed;

  const cut = collapsed.slice(0, maxLength);
  const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return boundary > maxLength * 0.5 ? cut.slice(0, boundary + 1).trim() : `${cut.trim()}…`;
}

async function main() {
  const candidates = await loadJson(join(GENERATED, 'candidates.json'), null);
  if (!candidates) {
    console.error('No candidates.json — run `npm run import:dry-run` first.');
    process.exitCode = 1;
    return;
  }

  const previous = resume
    ? await loadJson(join(GENERATED, 'enriched.json'), { records: [] })
    : { records: [] };
  const alreadyDone = new Set(
    previous.records.filter((r) => r.description).map((r) => r.externalIds?.wikidata),
  );

  const queue = candidates
    .filter((c) => !alreadyDone.has(c.externalIds?.wikidata))
    .slice(0, limit === Infinity ? undefined : limit);

  console.log(`Candidates       : ${candidates.length}`);
  console.log(`Already enriched : ${alreadyDone.size}`);
  console.log(`To enrich        : ${queue.length}\n`);

  if (queue.length === 0) {
    console.log('Nothing to do.');
    return;
  }

  const enriched = [];
  const missing = [];
  let processed = 0;

  for (let i = 0; i < queue.length; i += TITLES_PER_REQUEST) {
    const batch = queue.slice(i, i + TITLES_PER_REQUEST);

    const titles = new Map();
    for (const candidate of batch) {
      const title = titleFromUrl(candidate.externalIds?.wikipedia);
      if (title) titles.set(title, candidate);
    }

    let articles = new Map();
    if (titles.size > 0) {
      try {
        articles = await fetchArticleData([...titles.keys()]);
      } catch (error) {
        console.warn(`  batch at ${i} failed: ${error.message}`);
      }
    }

    for (const [title, candidate] of titles) {
      const article = articles.get(title);
      const extract = article?.extract ?? null;

      if (!extract) missing.push(candidate.name);

      enriched.push({
        ...candidate,

        shortDescription: toShortDescription(extract),
        description: toDescription(extract),

        /**
         * Attribution travels with the text. CC BY-SA requires crediting the
         * source and naming the licence; dropping this at import would make the
         * published site non-compliant.
         */
        descriptionSource: extract
          ? {
              type: 'wikipedia',
              tier: 3,
              title: article.title,
              url: article.canonicalUrl ?? candidate.externalIds?.wikipedia ?? null,
              licence: 'CC BY-SA 4.0',
              licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
              accessedAt: new Date().toISOString(),
            }
          : null,

        /**
         * Hero image from Wikidata P18, plus the article's lead image.
         *
         * Deduplicated by Commons file title rather than by URL: the two
         * sources usually point at the SAME photograph in different URL forms,
         * and comparing the strings listed every hero image twice. Licences are
         * resolved separately by `npm run images:licences` — none is guessed
         * here.
         */
        images: dedupeImages([
          ...(candidate.images ?? []),
          ...(article?.originalImage
            ? [{ commonsUrl: article.originalImage, role: 'article-lead' }]
            : []),
        ]),

        /**
         * A destination with no description is not publishable. Flagging it is
         * the honest alternative to writing one.
         */
        needsDescription: !extract,
        needsReview: candidate.needsReview || !extract,
        reviewNotes: [
          ...(candidate.reviewNotes ?? []),
          !extract && 'no Wikipedia extract available — description must be written by a human',
        ].filter(Boolean),
      });
    }

    // Candidates whose article URL could not be parsed still belong in the
    // output; losing them here would be a silent drop.
    for (const candidate of batch) {
      if (!titleFromUrl(candidate.externalIds?.wikipedia)) {
        missing.push(candidate.name);
        enriched.push({
          ...candidate,
          needsDescription: true,
          needsReview: true,
          reviewNotes: [...(candidate.reviewNotes ?? []), 'no usable Wikipedia article URL'],
        });
      }
    }

    processed += batch.length;
    process.stdout.write(`  enriched ${processed}/${queue.length}\r`);
    await sleep(DELAY_MS);
  }

  console.log('');

  const records = [...previous.records.filter((r) => alreadyDone.has(r.externalIds?.wikidata)), ...enriched];

  const withDescription = records.filter((r) => r.description).length;
  const withImage = records.filter((r) => (r.images ?? []).length > 0).length;

  await writeFile(
    join(GENERATED, 'enriched.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        counts: {
          total: records.length,
          withDescription,
          withoutDescription: records.length - withDescription,
          withImage,
        },
        records,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('='.repeat(70));
  console.log('ENRICHMENT');
  console.log('='.repeat(70));
  console.log(`  records            : ${records.length}`);
  console.log(`  with description   : ${withDescription}  (${((withDescription / records.length) * 100).toFixed(1)}%)`);
  console.log(`  needs a human      : ${records.length - withDescription}`);
  console.log(`  with an image      : ${withImage}  (${((withImage / records.length) * 100).toFixed(1)}%)`);

  if (missing.length > 0) {
    console.log(`\n  no extract available (first 15 of ${missing.length}):`);
    for (const name of missing.slice(0, 15)) console.log(`    ${name}`);
  }

  console.log('\nWritten to backend/src/seeds/generated/enriched.json');
  console.log('Descriptions are quoted from Wikipedia under CC BY-SA 4.0, with attribution.');
  console.log('Nothing was imported.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
