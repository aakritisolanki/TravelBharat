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
function settlementsQuery(regionQid, offset) {
  const classes = SETTLEMENT_CLASSES.map((q) => `wd:${q}`).join(' ');
  return `
    SELECT DISTINCT ?s ?sLabel ?coord ?population ?article WHERE {
      VALUES ?class { ${classes} }
      ?s wdt:P31 ?class ;
         wdt:P131* wd:${regionQid} ;
         wdt:P625 ?coord .
      OPTIONAL { ?s wdt:P1082 ?population }
      OPTIONAL { ?article schema:about ?s ; schema:isPartOf <https://en.wikipedia.org/> }
      FILTER (BOUND(?article) || BOUND(?population))
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }
    ORDER BY ?s
    LIMIT ${PAGE_SIZE}
    OFFSET ${offset}`;
}

/** Pages one area, folding rows into `byQid`. */
async function fetchSettlementsInto(byQid, areaQid) {
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await sparql(settlementsQuery(areaQid, page * PAGE_SIZE));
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
 * Settlements for a region, splitting by district when the whole-region query
 * is too expensive.
 *
 * Karnataka consistently exceeds the endpoint's budget as a single query — the
 * same behaviour discovery already handles this way. Without the split the
 * region silently yields no cities and every one of its destinations is left
 * unassigned.
 */
async function fetchSettlements(regionQid) {
  const byQid = new Map();

  try {
    await fetchSettlementsInto(byQid, regionQid);
    return byQid;
  } catch (error) {
    process.stdout.write(`splitting (${error.message}) `);
  }

  const districts = await fetchDistricts(regionQid);
  if (districts.length === 0) throw new Error('no districts to split by');

  let failed = 0;
  for (const district of districts) {
    try {
      await fetchSettlementsInto(byQid, district.qid);
    } catch {
      failed += 1;
    }
    await sleep(POLITE_DELAY_MS);
  }

  if (failed > 0) process.stdout.write(`[${failed}/${districts.length} districts failed] `);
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

  const assignments = [];
  const cities = new Map();
  let unassigned = 0;

  for (const [regionName, records] of byRegion) {
    const regionQid = records[0].region.qid;
    process.stdout.write(`${regionName.padEnd(42)}`);

    let settlements;
    try {
      settlements = await fetchSettlements(regionQid);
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
