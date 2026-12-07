import { parsePoint } from '../normalize.js';

/**
 * Wikidata discovery (Tier 2).
 *
 * Supplies the candidate list, coordinates, classes and Commons image link.
 * It never decides that something is a tourist destination — that is
 * taxonomy.js's job.
 *
 * THE 36/36 GUARANTEE
 * A region must never end up empty because a query timed out. Every region is
 * attempted whole; on failure it is split by district and the parts are
 * aggregated; if parts still fail, the failure is recorded explicitly and the
 * region is reported as INCOMPLETE rather than as having no destinations.
 * `discoverAll` refuses to return a result set that does not account for all
 * 36 regions.
 */

const ENDPOINT = 'https://query.wikidata.org/sparql';

// Wikimedia's policy requires a descriptive agent identifying the client.
const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; tourism catalogue import) node-fetch';

const POLITE_DELAY_MS = 800;
const MAX_ATTEMPTS = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class SparqlTimeout extends Error {}

async function sparql(query, { attempts = MAX_ATTEMPTS } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response;
    try {
      response = await fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}&format=json`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
      });
    } catch (cause) {
      lastError = new Error(`network failure: ${cause.message}`);
      await sleep(2000 * attempt);
      continue;
    }

    if (response.ok) return response.json();

    // 504 is the endpoint giving up on an expensive query — retrying the same
    // query rarely helps, so surface it as a distinct signal that the caller
    // should split the work rather than simply try again.
    if (response.status === 504) {
      lastError = new SparqlTimeout('query too expensive for the endpoint');
      if (attempt === attempts) throw lastError;
    } else if (response.status === 429) {
      lastError = new Error('rate limited');
      await sleep(5000 * attempt);
      continue;
    } else {
      throw new Error(`Wikidata HTTP ${response.status}`);
    }

    await sleep(1500 * attempt);
  }

  throw lastError ?? new Error('query failed');
}

/**
 * The 28 states and 8 union territories, current only.
 *
 * The `P576` filter is load-bearing: without it Wikidata's "state of India"
 * class also returns Bombay State, Mysore State, Hyderabad State and a dozen
 * other dissolved entities, which would be imported as real regions.
 */
export async function fetchRegions() {
  const query = `
    SELECT ?region ?regionLabel ?kind WHERE {
      { ?region wdt:P31 wd:Q12443800 . BIND("state" AS ?kind) }
      UNION
      { ?region wdt:P31 wd:Q467745 . BIND("union-territory" AS ?kind) }
      FILTER NOT EXISTS { ?region wdt:P576 ?dissolved }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`;

  const data = await sparql(query);

  return data.results.bindings.map((row) => ({
    qid: row.region.value.split('/').pop(),
    name: row.regionLabel.value,
    kind: row.kind.value,
  }));
}

/** Districts of a region, used to split queries that are too large. */
export async function fetchDistricts(regionQid) {
  const query = `
    SELECT ?district ?districtLabel WHERE {
      ?district wdt:P31 wd:Q1149652 ;
                wdt:P131 wd:${regionQid} .
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`;

  const data = await sparql(query);
  return data.results.bindings.map((row) => ({
    qid: row.district.value.split('/').pop(),
    name: row.districtLabel.value,
  }));
}

/**
 * Candidate sites within an administrative area.
 *
 * Requires coordinates, a Commons image and an English article — the same
 * three gates throughout. `P1435` (heritage designation) is requested because
 * an ASI or UNESCO designation is a Tier 1 confirmation that the place is a
 * recognised destination.
 */
/**
 * One page of candidates.
 *
 * ORDER BY is not cosmetic — it is what makes pagination correct. A bare
 * `LIMIT` on an unordered SPARQL result returns an ARBITRARY subset, and the
 * limit counts ROWS rather than entities: an item with three types and two
 * designations occupies six rows. Tamil Nadu, Kerala, Karnataka, Maharashtra
 * and Andhra Pradesh all sat at the old 1,500-row ceiling, so each was
 * silently truncated and major sites — Meenakshi, the Shore Temple, Srirangam
 * — simply fell outside the window. Deterministic ordering plus OFFSET paging
 * is what guarantees the whole region is seen.
 */
export function candidatesQuery(areaQid, limit, offset) {
  return `
    SELECT ?item ?itemLabel ?coord ?image ?article ?type ?parent ?designationLabel ?sitelinks WHERE {
      ?item wdt:P131* wd:${areaQid} ;
            wdt:P625 ?coord ;
            wdt:P18 ?image ;
            wdt:P31 ?type ;
            wikibase:sitelinks ?sitelinks .
      OPTIONAL { ?item wdt:P131 ?parent }
      OPTIONAL { ?item wdt:P1435 ?designation }
      ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }
    ORDER BY ?item ?type ?designationLabel
    LIMIT ${limit}
    OFFSET ${offset}`;
}

/** Rows per page. Small enough to stay well inside the endpoint's budget. */
const PAGE_SIZE = 2000;
/** Safety stop: 40 pages is 80,000 rows, far beyond any Indian region. */
const MAX_PAGES = 40;

/**
 * Fetches every page for an area, so nothing is truncated.
 * Returns the raw bindings; folding happens once, over the complete set.
 */
async function fetchAllRows(areaQid, { attempts } = {}) {
  const rows = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await sparql(candidatesQuery(areaQid, PAGE_SIZE, page * PAGE_SIZE), { attempts });
    const batch = data.results.bindings;
    rows.push(...batch);

    // A short page is the last page.
    if (batch.length < PAGE_SIZE) return { rows, truncated: false };
    await sleep(POLITE_DELAY_MS);
  }

  // Hit the safety stop — report it rather than silently returning a subset.
  return { rows, truncated: true };
}

/** Collapses the row-per-type result set into one record per entity. */
function foldRows(bindings) {
  const byQid = new Map();

  for (const row of bindings) {
    const qid = row.item.value.split('/').pop();
    const existing = byQid.get(qid);

    const type = row.type?.value.split('/').pop();
    const designation = row.designationLabel?.value;

    if (existing) {
      if (type) existing.types.add(type);
      if (designation) existing.designations.add(designation);
      continue;
    }

    byQid.set(qid, {
      wikidataId: qid,
      name: row.itemLabel?.value ?? null,
      coordinates: parsePoint(row.coord?.value),
      imageUrl: row.image?.value ?? null,
      articleUrl: row.article?.value ?? null,
      parentQid: row.parent?.value.split('/').pop() ?? null,
      /**
       * Number of Wikipedia language editions covering this entity. A strong,
       * free proxy for significance: a neighbourhood shrine has one, the Taj
       * Mahal has hundreds. Used by the significance scorer.
       */
      sitelinks: Number(row.sitelinks?.value ?? 0),
      types: new Set(type ? [type] : []),
      designations: new Set(designation ? [designation] : []),
    });
  }

  return [...byQid.values()].map((record) => ({
    ...record,
    types: [...record.types],
    designations: [...record.designations],
  }));
}

/**
 * Discovers candidates for one region, splitting by district if the whole-region
 * query is too expensive.
 *
 * Returns `{ candidates, strategy, incomplete, failures }`. `incomplete` is the
 * signal that the region's data is partial — it must reach the report rather
 * than being mistaken for genuine sparseness.
 */
export async function discoverRegion(region, { onProgress } = {}) {
  const failures = [];

  try {
    const { rows, truncated } = await fetchAllRows(region.qid);
    const candidates = foldRows(rows);

    if (truncated) {
      failures.push({ scope: region.name, error: 'hit the page-count safety stop' });
    }

    onProgress?.({ region: region.name, strategy: 'whole-region', found: candidates.length });
    return { candidates, strategy: 'whole-region', incomplete: truncated, failures };
  } catch (error) {
    if (!(error instanceof SparqlTimeout)) {
      failures.push({ scope: region.name, error: error.message });
    }
    onProgress?.({ region: region.name, strategy: 'splitting', reason: error.message });
  }

  // Split by district. This is what makes Karnataka and Tamil Nadu tractable —
  // both consistently exceed the endpoint's budget as a single query.
  let districts = [];
  try {
    districts = await fetchDistricts(region.qid);
  } catch (error) {
    failures.push({ scope: `${region.name} districts`, error: error.message });
    return { candidates: [], strategy: 'failed', incomplete: true, failures };
  }

  if (districts.length === 0) {
    failures.push({ scope: region.name, error: 'no districts to split by' });
    return { candidates: [], strategy: 'failed', incomplete: true, failures };
  }

  const byQid = new Map();
  let failedDistricts = 0;

  for (const district of districts) {
    await sleep(POLITE_DELAY_MS);
    try {
      const { rows, truncated } = await fetchAllRows(district.qid, { attempts: 2 });
      if (truncated) {
        failures.push({
          scope: `${region.name} / ${district.name}`,
          error: 'hit the page-count safety stop',
        });
        failedDistricts += 1;
      }
      for (const record of foldRows(rows)) {
        // A site can sit in two districts' transitive closure; keep one copy.
        if (!byQid.has(record.wikidataId)) byQid.set(record.wikidataId, record);
      }
    } catch (error) {
      failedDistricts += 1;
      failures.push({ scope: `${region.name} / ${district.name}`, error: error.message });
    }
  }

  onProgress?.({
    region: region.name,
    strategy: 'by-district',
    districts: districts.length,
    failed: failedDistricts,
    found: byQid.size,
  });

  return {
    candidates: [...byQid.values()],
    strategy: 'by-district',
    incomplete: failedDistricts > 0,
    failures,
  };
}

export const EXPECTED_STATES = 28;
export const EXPECTED_UNION_TERRITORIES = 8;
export const EXPECTED_REGIONS = EXPECTED_STATES + EXPECTED_UNION_TERRITORIES;

/**
 * Discovers every region, and refuses to return a partial country.
 *
 * The count assertion is deliberate: a silently missing region is the failure
 * mode that would be hardest to notice in a 2,000-record import.
 */
export async function discoverAll({ onProgress } = {}) {
  const regions = await fetchRegions();

  const states = regions.filter((r) => r.kind === 'state');
  const uts = regions.filter((r) => r.kind === 'union-territory');

  if (states.length !== EXPECTED_STATES || uts.length !== EXPECTED_UNION_TERRITORIES) {
    throw new Error(
      `Expected ${EXPECTED_STATES} states and ${EXPECTED_UNION_TERRITORIES} union territories, ` +
        `got ${states.length} and ${uts.length}. Refusing to continue with a partial country.`,
    );
  }

  const results = [];
  for (const region of regions) {
    await sleep(POLITE_DELAY_MS);
    const outcome = await discoverRegion(region, { onProgress });
    results.push({ region, ...outcome });
  }

  return results;
}
