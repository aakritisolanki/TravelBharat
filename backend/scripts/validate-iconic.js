#!/usr/bin/env node
/**
 * Iconic-destination sanity check.
 *
 *   npm run validate:iconic
 *
 * Reads the latest dry-run output and asks whether the pipeline found the
 * destinations any Indian traveller could name, for every one of the 36 states
 * and union territories. Each miss is attributed to a cause — query, taxonomy,
 * exclusion, significance, source or deduplication — because a miss is a
 * symptom of a systematic blind spot, and the fix belongs in the mechanism that
 * caused it.
 *
 * This does not import or modify anything. Exit code 1 when the miss rate
 * exceeds the tolerance, so it can gate an import.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  ICONIC_BY_REGION,
  ICONIC_COUNT,
  CITY_LEVEL,
  MissCause,
  matchesIconic,
} from '../src/import/iconic.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const GENERATED = path.join(here, '../src/seeds/generated');

/**
 * A handful of misses is expected and acceptable: some famous places genuinely
 * lack a Commons image or an English article, which are hard requirements the
 * catalogue cannot waive without fabricating data. A high rate means something
 * systematic is broken.
 */
const TOLERANCE = 0.15;

const RejectionToCause = {
  'no usable name': MissCause.METADATA,
  'missing or unparseable coordinates': MissCause.SOURCE,
  'coordinates outside India': MissCause.SOURCE,
  'no image': MissCause.SOURCE,
  'no English article': MissCause.SOURCE,
  'excluded class (settlement, infrastructure, institution)': MissCause.EXCLUSION,
  'class not in the tourism allowlist': MissCause.TAXONOMY,
  'the region entity itself': MissCause.EXCLUSION,
  'below the tourism-significance threshold for its category': MissCause.SIGNIFICANCE,
};

async function readJson(name) {
  try {
    return JSON.parse(await readFile(path.join(GENERATED, name), 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const [candidates, needsReview, report, rejections] = await Promise.all([
    readJson('candidates.json'),
    readJson('needs-review.json'),
    readJson('dry-run-report.json'),
    readJson('rejections.json'),
  ]);

  if (!candidates || !report) {
    console.error('No dry-run output found. Run `npm run import:dry-run` first.');
    process.exitCode = 1;
    return;
  }

  /**
   * Every record the pipeline kept, in any bucket. A destination routed to
   * enrichment or human review has NOT been lost — it is present and awaiting a
   * decision — so counting only `candidates.json` would report false misses.
   */
  const kept = [
    ...candidates,
    ...(needsReview?.enrich ?? []).map((e) => e.candidate),
    ...(needsReview?.review ?? []).map((e) => e.candidate),
  ];

  if (!rejections) {
    console.warn('No rejections.json — misses cannot be attributed. Re-run the dry run.\n');
  }

  const results = [];

  for (const [region, patterns] of Object.entries(ICONIC_BY_REGION)) {
    const inRegion = kept.filter((c) => (c.region?.name ?? null) === region);
    const rejected = rejections?.[region] ?? [];

    for (const pattern of patterns) {
      const hit = inRegion.find((c) => matchesIconic(pattern, c.name));
      if (hit) {
        results.push({ region, pattern, found: true, name: hit.name, score: hit.tourismScore });
        continue;
      }

      /**
       * Not kept — was it seen at all? The rejection log says which gate
       * stopped it, which is the difference between a taxonomy gap and a query
       * that never returned the entity.
       *
       * The SHORTEST matching name is chosen, not the first. Searching Bihar
       * for "Rajgir" matches both "Rajgir" and "Rajgir railway station"; taking
       * whichever happened to be logged first attributed the miss to the
       * station and hid the real cause.
       */
      const rejection = rejected
        .filter((r) => matchesIconic(pattern, r.name))
        .sort((a, b) => (a.name?.length ?? 0) - (b.name?.length ?? 0))[0];
      const cause = rejection
        ? (RejectionToCause[rejection.reason] ?? MissCause.UNKNOWN)
        : MissCause.QUERY;

      results.push({
        region,
        pattern,
        found: false,
        cause,
        rejectedAs: rejection?.name ?? null,
        reason: rejection?.reason ?? null,
      });
    }
  }

  /**
   * City-layer entries are separated before the rate is computed. They are not
   * destination-pipeline failures — rejecting a whole town as a "destination"
   * is the settlement rule working correctly — but they are still owed, so
   * they are reported rather than dropped.
   */
  const cityLayer = results.filter((r) => !r.found && CITY_LEVEL.has(r.pattern));
  const misses = results.filter((r) => !r.found && !CITY_LEVEL.has(r.pattern));
  const scored = ICONIC_COUNT - cityLayer.length;
  const rate = misses.length / scored;

  console.log('='.repeat(78));
  console.log('ICONIC DESTINATION SANITY CHECK');
  console.log('='.repeat(78));
  console.log(`  reference entries : ${ICONIC_COUNT} across ${Object.keys(ICONIC_BY_REGION).length} regions`);
  console.log(`  city-layer        : ${cityLayer.length}  (owed to the city layer, not scored here)`);
  console.log(`  scored            : ${scored}`);
  console.log(`  found             : ${scored - misses.length}`);
  console.log(`  missing           : ${misses.length}  (${(rate * 100).toFixed(1)}%)`);
  console.log(`  tolerance         : ${(TOLERANCE * 100).toFixed(0)}%`);

  if (cityLayer.length > 0) {
    console.log('\n  Awaiting the city layer:');
    console.log(`    ${cityLayer.map((c) => c.pattern.split('|')[0]).join(', ')}`);
  }

  if (misses.length > 0) {
    console.log(`\n${'='.repeat(78)}`);
    console.log('MISSES BY CAUSE — fix the mechanism, not the individual record');
    console.log('='.repeat(78));

    const byCause = new Map();
    for (const miss of misses) {
      byCause.set(miss.cause, [...(byCause.get(miss.cause) ?? []), miss]);
    }

    for (const [cause, list] of [...byCause.entries()].sort((a, b) => b[1].length - a[1].length)) {
      console.log(`\n  ${list.length}x  ${cause}`);
      for (const miss of list) {
        const detail = miss.rejectedAs ? `  [seen as "${miss.rejectedAs}"]` : '';
        console.log(`        ${miss.region} — ${miss.pattern}${detail}`);
      }
    }
  }

  const regionsWithMisses = new Set(misses.map((m) => m.region));
  console.log(`\n  regions fully covered : ${Object.keys(ICONIC_BY_REGION).length - regionsWithMisses.size}/${Object.keys(ICONIC_BY_REGION).length}`);

  if (rate > TOLERANCE) {
    console.log(`\nFAIL — miss rate ${(rate * 100).toFixed(1)}% exceeds the ${(TOLERANCE * 100).toFixed(0)}% tolerance.`);
    console.log('A cluster of misses in one cause is a systematic fault. Fix it before importing.');
    process.exitCode = 1;
    return;
  }

  console.log('\nPASS — no systematic blind spot detected.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
