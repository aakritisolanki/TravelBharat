/**
 * Dry run of the destination import.
 *
 * Discovers, curates and reports across all 36 states and union territories,
 * and writes candidates to JSON. IT TOUCHES NO DATABASE — this is the
 * checkpoint before anything is imported.
 *
 * Run with `npm run import:dry-run`.
 * Add `--regions=Goa,Sikkim` to work on a subset while iterating.
 */
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  discoverRegion,
  fetchRegions,
  EXPECTED_STATES,
  EXPECTED_UNION_TERRITORIES,
} from '../src/import/sources/wikidata.js';
import { curateRegion } from '../src/import/pipeline.js';
import { partitionCandidates } from '../src/import/dedupe.js';
import { REQUIRED_CATEGORIES } from '../src/import/taxonomy.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, '..', 'src', 'seeds', 'generated');
const SEED_DIR = join(HERE, '..', 'src', 'seeds', 'data');

const CATEGORY_ORDER = REQUIRED_CATEGORIES.map((c) => c.slug);

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--regions='));
const only = onlyArg ? new Set(onlyArg.slice(10).split(',').map((s) => s.trim())) : null;

/** The 62 hand-written destinations, so imports can be matched against them. */
async function loadExisting() {
  const [destinations, cities, states] = await Promise.all([
    readFile(join(SEED_DIR, 'destinations.json'), 'utf8').then(JSON.parse),
    readFile(join(SEED_DIR, 'cities.json'), 'utf8').then(JSON.parse),
    readFile(join(SEED_DIR, 'states.json'), 'utf8').then(JSON.parse),
  ]);

  const cityBySlug = new Map(cities.map((c) => [c.slug, c]));
  const stateBySlug = new Map(states.map((s) => [s.slug, s]));

  return destinations.map((d) => {
    const city = cityBySlug.get(d.city);
    const state = city ? stateBySlug.get(city.state) : null;
    return {
      name: d.name,
      slug: d.slug,
      city: d.city,
      stateName: state?.name ?? null,
      coordinates:
        typeof d.latitude === 'number' && typeof d.longitude === 'number'
          ? { latitude: d.latitude, longitude: d.longitude }
          : null,
      // The hand-written records carry no Wikidata id yet; backfilling them is
      // a prerequisite for the real import, and until then these match by
      // name and location only.
      externalIds: {},
    };
  });
}

function pad(value, width, align = 'left') {
  const text = String(value);
  return align === 'right' ? text.padStart(width) : text.padEnd(width);
}

async function main() {
  console.log('TravelBharat — destination import DRY RUN');
  console.log('No database is touched by this script.\n');

  const allRegions = await fetchRegions();
  const states = allRegions.filter((r) => r.kind === 'state');
  const uts = allRegions.filter((r) => r.kind === 'union-territory');

  console.log(`Regions resolved: ${states.length} states + ${uts.length} union territories`);

  if (states.length !== EXPECTED_STATES || uts.length !== EXPECTED_UNION_TERRITORIES) {
    console.error(
      `\nFATAL: expected ${EXPECTED_STATES}+${EXPECTED_UNION_TERRITORIES}, got ${states.length}+${uts.length}.`,
    );
    process.exit(1);
  }

  const regions = only ? allRegions.filter((r) => only.has(r.name)) : allRegions;
  if (only) console.log(`Restricted to: ${regions.map((r) => r.name).join(', ')}`);
  console.log('');

  const existing = await loadExisting();
  console.log(`Loaded ${existing.length} existing hand-written destinations to match against.\n`);

  const results = [];
  const incomplete = [];
  const allFailures = [];

  for (const [index, region] of regions.entries()) {
    process.stdout.write(`[${index + 1}/${regions.length}] ${pad(region.name, 42)}`);

    const discovery = await discoverRegion(region);
    const curated = curateRegion(discovery.candidates, region);

    if (discovery.incomplete) incomplete.push(region.name);
    allFailures.push(...discovery.failures);

    results.push({ ...curated, discovery: { strategy: discovery.strategy, incomplete: discovery.incomplete } });

    console.log(
      `${pad(discovery.strategy, 14)} raw ${pad(curated.stats.raw, 5, 'right')} → kept ${pad(curated.stats.accepted, 4, 'right')}` +
        (discovery.incomplete ? '  INCOMPLETE' : ''),
    );
  }

  /* ------------------------------------------------ Deduplicate globally */

  const everyCandidate = results.flatMap((r) => r.accepted);
  const { newRecords, enrich, review, collapsed } = partitionCandidates(everyCandidate, existing);

  /* --------------------------------------------------- Coverage table */

  console.log(`\n\n${'='.repeat(120)}`);
  console.log('COVERAGE BY REGION AND CATEGORY');
  console.log('='.repeat(120));

  const header =
    pad('REGION', 40) +
    pad('TYPE', 6) +
    CATEGORY_ORDER.map((c) => pad(c.slice(0, 8), 9, 'right')).join('') +
    pad('RAW', 7, 'right') +
    pad('KEPT', 6, 'right') +
    pad('T1', 5, 'right');
  console.log(header);
  console.log('-'.repeat(120));

  const sorted = [...results].sort((a, b) => b.stats.accepted - a.stats.accepted);
  const totals = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0]));
  let rawTotal = 0;
  let keptTotal = 0;
  let tier1Total = 0;

  for (const result of sorted) {
    for (const category of CATEGORY_ORDER) {
      totals[category] += result.stats.byCategory[category] ?? 0;
    }
    rawTotal += result.stats.raw;
    keptTotal += result.stats.accepted;
    tier1Total += result.stats.tier1;

    console.log(
      pad(result.region.name, 40) +
        pad(result.region.kind === 'state' ? 'State' : 'UT', 6) +
        CATEGORY_ORDER.map((c) => pad(result.stats.byCategory[c] ?? 0, 9, 'right')).join('') +
        pad(result.stats.raw, 7, 'right') +
        pad(result.stats.accepted, 6, 'right') +
        pad(result.stats.tier1, 5, 'right'),
    );
  }

  console.log('-'.repeat(120));
  console.log(
    pad('TOTAL', 46) +
      CATEGORY_ORDER.map((c) => pad(totals[c], 9, 'right')).join('') +
      pad(rawTotal, 7, 'right') +
      pad(keptTotal, 6, 'right') +
      pad(tier1Total, 5, 'right'),
  );

  /* ---------------------------------------------------------- Diagnostics */

  console.log(`\n${'='.repeat(70)}`);
  console.log('CURATION — WHY CANDIDATES WERE REJECTED');
  console.log('='.repeat(70));

  const reasons = {};
  for (const result of results) {
    for (const [reason, count] of Object.entries(result.stats.byReason)) {
      reasons[reason] = (reasons[reason] ?? 0) + count;
    }
  }
  for (const [reason, count] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${pad(count, 6, 'right')}  ${reason}`);
  }

  const emptyCategories = CATEGORY_ORDER.filter((c) => totals[c] === 0);
  const thin = sorted.filter((r) => r.stats.accepted < 10);

  console.log(`\n${'='.repeat(70)}`);
  console.log('ATTENTION REQUIRED');
  console.log('='.repeat(70));
  console.log(`  regions covered              : ${results.length}/${regions.length}`);
  console.log(`  regions with incomplete data : ${incomplete.length}${incomplete.length ? ` — ${incomplete.join(', ')}` : ''}`);
  console.log(`  regions with < 10 kept       : ${thin.length}${thin.length ? ` — ${thin.map((r) => `${r.region.name} (${r.stats.accepted})`).join(', ')}` : ''}`);
  console.log(`  categories with zero records : ${emptyCategories.length ? emptyCategories.join(', ') : 'none'}`);
  console.log(`  query failures logged        : ${allFailures.length}`);

  console.log(`\n${'='.repeat(70)}`);
  console.log('DEDUPLICATION AGAINST THE EXISTING 62');
  console.log('='.repeat(70));
  const accountedFor = newRecords.length + enrich.length + review.length + collapsed.length;
  console.log(`  new destinations       : ${newRecords.length}`);
  console.log(`  enrich existing        : ${enrich.length}`);
  console.log(`  needs human review     : ${review.length}`);
  console.log(`  cross-region duplicates: ${collapsed.length}`);
  console.log(`  accounted for          : ${accountedFor} of ${everyCandidate.length}`);
  if (accountedFor !== everyCandidate.length) {
    console.log('  WARNING: counts do not reconcile — a candidate was lost.');
  }

  /* ---------------------------------------------------------------- Output */

  await mkdir(OUT_DIR, { recursive: true });

  const payload = {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    regionsCovered: results.length,
    summary: {
      raw: rawTotal,
      kept: keptTotal,
      byCategory: totals,
      tier1: tier1Total,
      newRecords: newRecords.length,
      enrich: enrich.length,
      review: review.length,
      collapsedDuplicates: collapsed.length,
      incompleteRegions: incomplete,
    },
    perRegion: results.map((r) => ({
      region: r.region,
      strategy: r.discovery.strategy,
      incomplete: r.discovery.incomplete,
      stats: r.stats,
      unrecognisedClasses: r.unrecognisedClasses,
    })),
    failures: allFailures,
  };

  /**
   * Every rejection, per region, in its own file.
   *
   * Kept out of the main report because it is an order of magnitude larger than
   * everything else, but it is not optional: without it a missing destination
   * cannot be attributed to a gate, and "was it never discovered?" versus "was
   * it discovered and filtered?" is the single most useful diagnostic question.
   * `npm run validate:iconic` reads this to classify each miss.
   */
  const rejections = Object.fromEntries(results.map((r) => [r.region.name, r.rejected]));

  await writeFile(join(OUT_DIR, 'dry-run-report.json'), JSON.stringify(payload, null, 2), 'utf8');
  await writeFile(join(OUT_DIR, 'candidates.json'), JSON.stringify(newRecords, null, 2), 'utf8');
  await writeFile(join(OUT_DIR, 'rejections.json'), JSON.stringify(rejections), 'utf8');
  await writeFile(
    join(OUT_DIR, 'needs-review.json'),
    JSON.stringify({ enrich, review }, null, 2),
    'utf8',
  );

  console.log(`\nWritten to backend/src/seeds/generated/`);
  console.log('  dry-run-report.json   coverage and diagnostics');
  console.log('  candidates.json       proposed new destinations');
  console.log('  rejections.json       every rejection and its reason');
  console.log('  needs-review.json     enrichment and ambiguous matches');
  console.log('\nNothing was imported. Review the table above before proceeding.');
}

main().catch((error) => {
  console.error('\nDry run failed:', error.message);
  process.exit(1);
});
