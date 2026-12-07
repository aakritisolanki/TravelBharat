#!/usr/bin/env node
/**
 * City layer derivation.
 *
 *   npm run import:cities
 *   npm run import:cities -- --regions="Rajasthan,Goa"
 *
 * WHY THIS EXISTS
 * The catalogue's hierarchy is India → State → City → Destination, and the URL
 * scheme depends on it. But Wikidata's containment chain does not supply a city
 * for most destinations: measured across the 2,096 curated candidates, 1,025
 * sit directly under a DISTRICT and 389 under the state itself. Only about a
 * third have a city or town as their immediate parent.
 *
 * WHAT "CITY" MEANS HERE
 * The nearest settlement a visitor would actually base themselves in — which is
 * what a printed travel guide means by it too. Khajuraho's temples are
 * administratively in Chhatarpur district; the town you stay in is Khajuraho.
 *
 * HOW IT AVOIDS FABRICATION
 * Nothing is guessed. A city is either
 *   (a) read directly from the destination's own containment chain, or
 *   (b) computed from coordinates as the nearest real settlement,
 * and every assignment records which method was used and the distance in
 * kilometres. Anything beyond `REVIEW_DISTANCE_KM` is flagged for a human, and
 * a destination with no settlement within `MAX_DISTANCE_KM` gets NO city at all
 * rather than a made-up one.
 *
 * Writes `city-assignments.json`. Touches no database.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `parsePoint` is imported rather than reimplemented deliberately. A local copy
 * returning GeoJSON silently produced NaN distances against `distanceMetres`,
 * which expects `{latitude, longitude}` — every comparison was false, so the
 * first settlement encountered won and 29 of Goa's 33 destinations were
 * assigned to the same obscure village. One shared parser, one coordinate
 * shape.
 */
import { distanceMetres, cleanText, parsePoint } from '../src/import/normalize.js';
import { fetchDistricts } from '../src/import/sources/wikidata.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GENERATED = join(HERE, '..', 'src', 'seeds', 'generated');

const ENDPOINT = 'https://query.wikidata.org/sparql';
const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; city layer derivation) node-fetch';

/** Beyond this, a settlement is not a plausible base for visiting the site. */
const MAX_DISTANCE_KM = 30;
/** Beyond this, the assignment is plausible but wants a human to confirm it. */
const REVIEW_DISTANCE_KM = 15;

const POLITE_DELAY_MS = 700;
const PAGE_SIZE = 2000;
const MAX_PAGES = 20;

const args = process.argv.slice(2);
const regionArg = args.find((a) => a.startsWith('--regions='));
const onlyRegions = regionArg
  ? new Set(regionArg.slice(10).split(',').map((s) => s.trim()))
  : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query) {
  let backoff = 3000;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}&format=json`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
    });
    if (response.ok) return response.json();
    if (response.status === 429 || response.status === 504 || response.status >= 500) {
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 60_000);
      continue;
    }
    throw new Error(`Wikidata HTTP ${response.status}`);
  }
  throw new Error('query failed after 4 attempts');
}

/**
 * Settlement classes accepted as a visitor base.
 *
 * Enumerated explicitly rather than walked with `P31/P279* Q486972`. The
 * subclass walk is correct but far too expensive: combined with the `P131*`
 * containment closure it timed out on Rajasthan after four attempts. These are
 * the classes actually observed as parents across the 2,096 candidates, plus
 * the generic ones.
 */
const SETTLEMENT_CLASSES = [
  'Q515', // city
  'Q3957', // town
  'Q486972', // human settlement
  'Q532', // village
  'Q56436498', // village in India
  'Q58339518', // town in India
  'Q15284', // municipality
  'Q1549591', // big city
  'Q174844', // megacity
  'Q200250', // metropolis
  'Q51929311', // largest city
  'Q11271835', // state capital
  'Q112684326', // municipality of India
  'Q18918041', // municipality of West Bengal
  'Q2322432', // Nagar Panchayat
  'Q105074756', // municipal corporation of West Bengal
  'Q1637706', // city with millions of inhabitants
  'Q208511', // global city
  'Q1074523', // planned community
];

/**
 * Settlements in a region that could serve as a visitor base.
 *
 * The article-or-population requirement is a quality gate, not an arbitrary
 * one: Wikidata holds hundreds of thousands of Indian hamlets with nothing but
 * a name and a point. A settlement with neither an English article nor a
 * recorded population cannot support a city page and is not somewhere a visitor
 * would be directed to stay.
 */
/**
 * Two required-triple variants instead of one filtered query.
 *
 * The obvious form — two OPTIONALs and `FILTER (BOUND(?a) || BOUND(?b))` —
 * forces the endpoint to build both optional joins across the whole containment
 * closure before discarding most of it, and it timed out on Karnataka even
 * after four attempts. Asking the two questions separately makes each a plain
 * required join, and the union of the answers is identical.
 */
function settlementsQuery(regionQid, offset, variant) {
  const classes = SETTLEMENT_CLASSES.map((q) => `wd:${q}`).join(' ');

  const requirement =
    variant === 'article'
      ? `?article schema:about ?s ; schema:isPartOf <https://en.wikipedia.org/> .
         OPTIONAL { ?s wdt:P1082 ?population }`
      : `?s wdt:P1082 ?population .
         OPTIONAL { ?article schema:about ?s ; schema:isPartOf <https://en.wikipedia.org/> }`;

  return `
    SELECT DISTINCT ?s ?sLabel ?coord ?population ?article WHERE {
      VALUES ?class { ${classes} }
      ?s wdt:P31 ?class ;
         wdt:P131* wd:${regionQid} ;
         wdt:P625 ?coord .
      ${requirement}
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }
    ORDER BY ?s
    LIMIT ${PAGE_SIZE}
    OFFSET ${offset}`;
}

/**
 * Bounding box around a region's own destinations, padded.
 *
 * Derived from data we already hold rather than a hard-coded table of state
 * extents, so it stays correct without maintenance. The padding is generous
 * because the box only has to be a cheap *pre-filter* — membership is confirmed
 * separately by `filterToRegion`.
 */
function boundingBox(records, padDegrees = 1.0) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const record of records) {
    const c = record.coordinates;
    if (!c) continue;
    minLat = Math.min(minLat, c.latitude);
    maxLat = Math.max(maxLat, c.latitude);
    minLon = Math.min(minLon, c.longitude);
    maxLon = Math.max(maxLon, c.longitude);
  }

  if (!Number.isFinite(minLat)) return null;

  return {
    southWest: `Point(${(minLon - padDegrees).toFixed(4)} ${(minLat - padDegrees).toFixed(4)})`,
    northEast: `Point(${(maxLon + padDegrees).toFixed(4)} ${(maxLat + padDegrees).toFixed(4)})`,
  };
}

/**
 * Settlements inside a coordinate box.
 *
 * Karnataka's `P131*` containment closure is pathological: even a bare COUNT
 * with no label service returns 504 after 66 seconds, and every district split
 * failed too because Karnataka's districts are not typed as "district of
 * India" (fetchDistricts finds exactly one). The geospatial index does not care
 * about the containment graph, so the box sidesteps the problem entirely.
 */
function bboxSettlementsQuery(box, offset, variant) {
  const classes = SETTLEMENT_CLASSES.map((q) => `wd:${q}`).join(' ');

  const requirement =
    variant === 'article'
      ? `?article schema:about ?s ; schema:isPartOf <https://en.wikipedia.org/> .
         OPTIONAL { ?s wdt:P1082 ?population }`
      : `?s wdt:P1082 ?population .
         OPTIONAL { ?article schema:about ?s ; schema:isPartOf <https://en.wikipedia.org/> }`;

  return `
    SELECT DISTINCT ?s ?sLabel ?coord ?population ?article WHERE {
      SERVICE wikibase:box {
        ?s wdt:P625 ?coord .
        bd:serviceParam wikibase:cornerSouthWest "${box.southWest}"^^geo:wktLiteral .
        bd:serviceParam wikibase:cornerNorthEast "${box.northEast}"^^geo:wktLiteral .
      }
      VALUES ?class { ${classes} }
      ?s wdt:P31 ?class .
      ${requirement}
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }
    ORDER BY ?s
    LIMIT ${PAGE_SIZE}
    OFFSET ${offset}`;
}

/**
 * Keeps only settlements that actually sit inside the region.
 *
 * A padded box necessarily spills over state lines, and assigning a Karnataka
 * destination to a town in Goa would put a wrong city on a real page. Rather
 * than the transitive `P131*` that fails here, membership is checked with
 * fixed-depth paths — four levels covers settlement to taluk to district to
 * state with room to spare, and each is a cheap indexed join.
 */
async function filterToRegion(byQid, regionQid) {
  const qids = [...byQid.keys()];
  const inRegion = new Set();
  const BATCH = 250;

  for (let i = 0; i < qids.length; i += BATCH) {
    const values = qids.slice(i, i + BATCH).map((q) => `wd:${q}`).join(' ');
    const data = await sparql(`
      SELECT DISTINCT ?s WHERE {
        VALUES ?s { ${values} }
        ?s wdt:P131/wdt:P131?/wdt:P131?/wdt:P131? wd:${regionQid} .
      }`);

    for (const row of data.results.bindings) inRegion.add(row.s.value.split('/').pop());
    await sleep(POLITE_DELAY_MS);
  }

  for (const qid of qids) {
    if (!inRegion.has(qid)) byQid.delete(qid);
  }
}

/**
 * Pages a query into `byQid`.
 *
 * `buildQuery(offset)` lets the same paging and folding serve both the
 * containment query and the bounding-box fallback.
 */
async function fetchSettlementsInto(byQid, buildQuery) {
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await sparql(buildQuery(page * PAGE_SIZE));
    const rows = data.results.bindings;

    for (const row of rows) {
      const qid = row.s.value.split('/').pop();
      if (byQid.has(qid)) continue;
      const coordinates = parsePoint(row.coord?.value);
      if (!coordinates) continue;

      const label = row.sLabel?.value ?? null;
      // A bare QID means no English label; it cannot be a city name.
      if (!label || /^Q\d+$/.test(label)) continue;

      byQid.set(qid, {
        qid,
        name: cleanText(label, 120),
        coordinates,
        population: row.population ? Number(row.population.value) : null,
        articleUrl: row.article?.value ?? null,
      });
    }

    if (rows.length < PAGE_SIZE) return;
    await sleep(POLITE_DELAY_MS);
  }
}

/**
 * Settlements for a region, by containment where that works and by geography
 * where it does not.
 *
 * Three strategies, in descending order of directness:
 *   1. `P131*` containment — correct and cheap for 35 of the 36 regions.
 *   2. Bounding box + membership check — for regions whose containment closure
 *      the endpoint cannot evaluate. Karnataka returns 504 on even a bare
 *      COUNT after 66 seconds.
 *   3. District split — a weak last resort, since `fetchDistricts` depends on
 *      districts being typed as "district of India" and Karnataka's are not.
 */
async function fetchSettlements(regionQid, records) {
  const byQid = new Map();
  const variants = ['article', 'population'];

  const failedVariants = [];
  for (const variant of variants) {
    try {
      await fetchSettlementsInto(byQid, (offset) =>
        settlementsQuery(regionQid, offset, variant),
      );
    } catch {
      failedVariants.push(variant);
    }
    await sleep(POLITE_DELAY_MS);
  }

  if (failedVariants.length === 0) return byQid;

  // Strategy 2: geography instead of containment.
  const box = boundingBox(records);
  if (box) {
    process.stdout.write(`bbox (${failedVariants.join(', ')} timed out) `);

    const beforeBox = byQid.size;
    let boxFailed = false;
    for (const variant of failedVariants) {
      try {
        await fetchSettlementsInto(byQid, (offset) =>
          bboxSettlementsQuery(box, offset, variant),
        );
      } catch {
        boxFailed = true;
      }
      await sleep(POLITE_DELAY_MS);
    }

    if (byQid.size > beforeBox) {
      // A padded box spills across state lines; keep only genuine members.
      const beforeFilter = byQid.size;
      await filterToRegion(byQid, regionQid);
      process.stdout.write(`[${beforeFilter}→${byQid.size} in region] `);
      if (!boxFailed) return byQid;
    }
  }

  process.stdout.write(`splitting `);

  const districts = await fetchDistricts(regionQid);
  if (districts.length === 0) return byQid;

  let failed = 0;
  for (const district of districts) {
    for (const variant of failedVariants) {
      try {
        await fetchSettlementsInto(byQid, (offset) =>
          settlementsQuery(district.qid, offset, variant),
        );
      } catch {
        failed += 1;
      }
    }
    await sleep(POLITE_DELAY_MS);
  }

  if (failed > 0) process.stdout.write(`[${failed} district queries failed] `);
  return byQid;
}

/**
 * Population at which a settlement is a place a visitor would recognise and
 * find lodging in, rather than an outlying hamlet.
 */
const TOWN_POPULATION = 20_000;

/**
 * Preference tiers, tried in order.
 *
 * Nearest-settlement alone gives technically-correct, useless answers: Taragarh
 * Fort and the Adhai Din Ka Jhonpra both resolved to "Bhawani Khera, Ajmer", a
 * hamlet 2 km away inside Ajmer's own urban area, when the city a visitor
 * searches for — and stays in — is Ajmer. So a substantial town outranks a
 * closer hamlet, within a wider radius, and only if no town qualifies does the
 * search fall back to smaller places over shorter distances.
 */
const TIERS = [
  {
    name: 'town',
    radiusKm: 25,
    accepts: (s) => (s.population ?? 0) >= TOWN_POPULATION,
  },
  {
    name: 'documented',
    radiusKm: 20,
    // An English article is the weaker signal that a place is somewhere real
    // enough to name, and is what lets its city page carry a description.
    accepts: (s) => Boolean(s.articleUrl),
  },
  {
    name: 'settlement',
    radiusKm: 15,
    accepts: () => true,
  },
];

/**
 * Chooses the city for one destination.
 *
 * Containment always wins: if the destination's own parent is a settlement we
 * know about, that is a fact from the source rather than a computation.
 */
function chooseCity(destination, settlements) {
  const direct = settlements.get(destination.parentQid);
  if (direct) {
    return { city: direct, distanceKm: 0, method: 'containment', needsReview: false };
  }

  const point = destination.coordinates;
  if (!point) return null;

  // Measure once, then let each tier filter the same list.
  const measured = [];
  for (const settlement of settlements.values()) {
    const metres = distanceMetres(point, settlement.coordinates);
    // distanceMetres returns Infinity for a missing point; NaN would silently
    // lose every comparison, so both are rejected explicitly.
    if (!Number.isFinite(metres)) continue;
    measured.push({ settlement, km: metres / 1000 });
  }
  measured.sort((a, b) => a.km - b.km);

  for (const tier of TIERS) {
    const hit = measured.find((m) => m.km <= tier.radiusKm && tier.accepts(m.settlement));
    if (!hit) continue;

    return {
      city: hit.settlement,
      distanceKm: Number(hit.km.toFixed(2)),
      method: `nearest-${tier.name}`,
      needsReview: hit.km > REVIEW_DISTANCE_KM,
    };
  }

  return null;
}

async function main() {
  const enriched = JSON.parse(await readFile(join(GENERATED, 'enriched.json'), 'utf8'));

  const byRegion = new Map();
  for (const record of enriched.records) {
    const name = record.region?.name;
    if (!name) continue;
    if (onlyRegions && !onlyRegions.has(name)) continue;
    if (!byRegion.has(name)) byRegion.set(name, []);
    byRegion.get(name).push(record);
  }

  console.log(`Regions to process: ${byRegion.size}\n`);

  /**
   * Previous output, carried forward.
   *
   * Without this, `--regions=Karnataka` would write a file containing only
   * Karnataka and silently discard the other 35 regions. The taxonomy resolver
   * had exactly this bug and it destroyed 68 resolutions before it was caught;
   * re-running one region must never be a destructive act.
   */
  let assignments = [];
  const cities = new Map();
  let unassigned = 0;

  try {
    const previous = JSON.parse(
      await readFile(join(GENERATED, 'city-assignments.json'), 'utf8'),
    );
    const reprocessing = new Set(byRegion.keys());

    assignments = (previous.assignments ?? []).filter((a) => !reprocessing.has(a.region));
    for (const city of previous.cities ?? []) {
      if (reprocessing.has(city.region?.name)) continue;
      cities.set(city.wikidataId, { ...city });
    }
    unassigned = assignments.filter((a) => !a.city).length;

    if (assignments.length > 0) {
      console.log(`Carried forward: ${assignments.length} assignments from regions not in this run\n`);
    }
  } catch {
    // No previous run; start clean.
  }

  for (const [regionName, records] of byRegion) {
    const regionQid = records[0].region.qid;
    process.stdout.write(`${regionName.padEnd(42)}`);

    let settlements;
    try {
      settlements = await fetchSettlements(regionQid, records);
    } catch (error) {
      console.log(`FAILED — ${error.message}`);
      continue;
    }

    let assigned = 0;
    let review = 0;

    for (const record of records) {
      const choice = chooseCity(record, settlements);

      if (!choice) {
        unassigned += 1;
        assignments.push({
          wikidata: record.externalIds?.wikidata,
          name: record.name,
          region: regionName,
          city: null,
          reason: `no settlement within ${MAX_DISTANCE_KM} km`,
        });
        continue;
      }

      assigned += 1;
      if (choice.needsReview) review += 1;

      const key = choice.city.qid;
      if (!cities.has(key)) {
        cities.set(key, {
          wikidataId: key,
          name: choice.city.name,
          region: { qid: regionQid, name: regionName },
          coordinates: choice.city.coordinates,
          population: choice.city.population,
          articleUrl: choice.city.articleUrl,
          destinationCount: 0,
        });
      }
      cities.get(key).destinationCount += 1;

      assignments.push({
        wikidata: record.externalIds?.wikidata,
        name: record.name,
        region: regionName,
        city: { wikidataId: key, name: choice.city.name },
        distanceKm: choice.distanceKm,
        method: choice.method,
        needsReview: choice.needsReview,
      });
    }

    console.log(
      `settlements ${String(settlements.size).padStart(5)}  ` +
        `assigned ${String(assigned).padStart(4)}/${String(records.length).padEnd(4)}  ` +
        `review ${review}`,
    );
    await sleep(POLITE_DELAY_MS);
  }

  const byMethod = {};
  let needsReview = 0;
  for (const a of assignments) {
    if (!a.city) continue;
    byMethod[a.method] = (byMethod[a.method] ?? 0) + 1;
    if (a.needsReview) needsReview += 1;
  }

  await writeFile(
    join(GENERATED, 'city-assignments.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        rules: {
          maxDistanceKm: MAX_DISTANCE_KM,
          reviewDistanceKm: REVIEW_DISTANCE_KM,
          note:
            'containment = read from the destination\'s own P131 parent. ' +
            'nearest = computed from coordinates. No city is ever invented; ' +
            'a destination with no settlement in range is left unassigned.',
        },
        counts: {
          destinations: assignments.length,
          assigned: assignments.length - unassigned,
          unassigned,
          byMethod,
          needsReview,
          distinctCities: cities.size,
        },
        cities: [...cities.values()].sort((a, b) => b.destinationCount - a.destinationCount),
        assignments,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`\n${'='.repeat(70)}`);
  console.log('CITY LAYER');
  console.log('='.repeat(70));
  console.log(`  destinations        : ${assignments.length}`);
  console.log(`  assigned a city     : ${assignments.length - unassigned}`);
  console.log(`  left unassigned     : ${unassigned}`);
  for (const [method, count] of Object.entries(byMethod).sort((a, b) => b[1] - a[1])) {
    console.log(`  via ${method.padEnd(16)}: ${count}`);
  }
  console.log(`  flagged for review  : ${needsReview}  (further than ${REVIEW_DISTANCE_KM} km)`);
  console.log(`  distinct cities     : ${cities.size}`);
  console.log('\nWritten to backend/src/seeds/generated/city-assignments.json');
  console.log('Nothing was imported.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
