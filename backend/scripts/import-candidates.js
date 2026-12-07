#!/usr/bin/env node
/**
 * Import curated candidates into MongoDB.
 *
 *   npm run import:run -- --dry-run     report what would change, write nothing
 *   npm run import:run                  apply
 *
 * Reads the three generated artefacts — enriched.json, city-assignments.json
 * and image-map.json — and writes States, Cities and Destinations.
 *
 * WHAT IT WILL NOT DO
 * - It never publishes. Every destination is written `verified: false,
 *   published: false`; the catalogue reaches the public site only when a human
 *   acts in the admin interface.
 * - It never invents a required field. A record with no description, no city or
 *   no usable image is SKIPPED and counted, not padded to satisfy the schema.
 * - It never overwrites hand-written content. Existing records are matched on
 *   `externalIds.wikidata` and only filled in where fields are empty.
 *
 * IDEMPOTENCY
 * Keyed on `externalIds.wikidata` for destinations and on slug+state for cities
 * and states, so re-running updates rather than duplicates. Safe to re-run.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { State, City, Category, Destination } from '../src/models/index.js';
import { slugify } from '../src/utils/slugify.js';
import { commonsTitleFromUrl } from '../src/import/images.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GENERATED = join(HERE, '..', 'src', 'seeds', 'generated');
const DATA = join(HERE, '..', 'src', 'seeds', 'data');

const dryRun = process.argv.includes('--dry-run');

/**
 * Region groupings, following the standard zonal division used by the Ministry
 * of Home Affairs. Required by the State schema and not derivable from
 * Wikidata, so it is stated explicitly rather than guessed per record.
 */
const REGION_BY_STATE = {
  'Jammu and Kashmir': 'north',
  Ladakh: 'north',
  'Himachal Pradesh': 'north',
  Punjab: 'north',
  Haryana: 'north',
  Chandigarh: 'north',
  Rajasthan: 'north',
  'Uttar Pradesh': 'north',
  Uttarakhand: 'north',
  'National Capital Territory of Delhi': 'north',
  Delhi: 'north',

  Bihar: 'east',
  Jharkhand: 'east',
  Odisha: 'east',
  'West Bengal': 'east',

  Goa: 'west',
  Gujarat: 'west',
  Maharashtra: 'west',
  'Dadra and Nagar Haveli and Daman and Diu': 'west',

  'Andhra Pradesh': 'south',
  Karnataka: 'south',
  Kerala: 'south',
  'Tamil Nadu': 'south',
  Telangana: 'south',
  Puducherry: 'south',
  Lakshadweep: 'south',
  'Andaman and Nicobar Islands': 'south',

  'Arunachal Pradesh': 'northeast',
  Assam: 'northeast',
  Manipur: 'northeast',
  Meghalaya: 'northeast',
  Mizoram: 'northeast',
  Nagaland: 'northeast',
  Sikkim: 'northeast',
  Tripura: 'northeast',

  Chhattisgarh: 'central',
  'Madhya Pradesh': 'central',
};

/**
 * Wikidata's label differs from the name already in the database for the
 * capital. Without this the import would create a second "Delhi".
 */
const STATE_NAME_OVERRIDES = {
  'National Capital Territory of Delhi': 'Delhi',
};

const CATEGORY_META = {
  heritage: { name: 'Heritage', icon: 'landmark', colorAccent: '#B45309' },
  religious: { name: 'Religious', icon: 'church', colorAccent: '#7C3AED' },
  nature: { name: 'Nature', icon: 'trees', colorAccent: '#15803D' },
  wildlife: { name: 'Wildlife', icon: 'paw-print', colorAccent: '#166534' },
  beach: { name: 'Beach', icon: 'waves', colorAccent: '#0369A1' },
  'hill-station': { name: 'Hill Station', icon: 'mountain', colorAccent: '#0F766E' },
  museum: { name: 'Museum', icon: 'building-2', colorAccent: '#9333EA' },
  adventure: { name: 'Adventure', icon: 'tent', colorAccent: '#C2410C' },
};

async function loadJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

/**
 * Alt text for an ingested photograph.
 *
 * Alt text is required by the schema so an accessibility failure cannot be
 * introduced. The destination's own name is used because it is accurate and
 * verifiable — writing an invented visual description of a photograph nobody
 * has looked at would be worse than a plain one.
 */
function altTextFor(destinationName, index) {
  return index === 0 ? destinationName : `${destinationName} (${index + 1})`;
}

/**
 * Attribution line displayed under the image, within the schema's 200-char cap.
 *
 * Commons `Artist` fields are free-form wiki markup and some run to hundreds of
 * characters ("This Photo was taken by Timothy…", full permission statements).
 * The licence is the part that must never be lost, so it is reserved first and
 * the artist is trimmed to fit around it — losing the photographer's name
 * entirely would break the attribution the licence requires.
 */
const CREDIT_MAX = 200;

/** Collapses whitespace and caps a free-form source field to the schema limit. */
function trimField(value, max) {
  if (!value) return null;
  const collapsed = String(value).replace(/\s+/g, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, max - 1)}…`;
}

function creditFor(image) {
  const artist = image.artist?.trim().replace(/\s+/g, ' ') || null;
  const licence = image.licence?.trim() || null;

  if (!artist) return licence;
  if (!licence) return artist.slice(0, CREDIT_MAX);

  const separator = ' — ';
  const room = CREDIT_MAX - licence.length - separator.length;
  if (artist.length <= room) return `${artist}${separator}${licence}`;

  // Ellipsis marks that the name was shortened rather than misspelt.
  return `${artist.slice(0, Math.max(0, room - 1))}…${separator}${licence}`;
}

/**
 * Commons file page URL, within the schema's 500-char cap.
 *
 * A URL cannot be truncated — a cut link is worse than none, because it looks
 * like attribution while pointing nowhere. When the stored description URL is
 * too long, one is rebuilt from the file title instead.
 */
const SOURCE_URL_MAX = 500;

function sourceUrlFor(ingested, image) {
  const candidates = [ingested?.sourcePage, image?.sourcePage].filter(Boolean);

  for (const url of candidates) {
    if (url.length <= SOURCE_URL_MAX) return url;
  }

  const title = commonsTitleFromUrl(image?.commonsUrl ?? ingested?.sourceUrl);
  if (title) {
    const rebuilt = `https://commons.wikimedia.org/wiki/${encodeURIComponent(title).replace(/%3A/, ':')}`;
    if (rebuilt.length <= SOURCE_URL_MAX) return rebuilt;
  }

  return null;
}

async function main() {
  const [enriched, cityData, imageMap] = await Promise.all([
    loadJson(join(GENERATED, 'enriched.json')),
    loadJson(join(GENERATED, 'city-assignments.json')),
    loadJson(join(DATA, 'image-map.json')),
  ]);

  console.log(`${dryRun ? 'DRY RUN — nothing will be written' : 'APPLYING'}\n`);

  await connectDatabase();

  const stats = {
    statesCreated: 0,
    categoriesCreated: 0,
    citiesCreated: 0,
    destinationsCreated: 0,
    destinationsUpdated: 0,
    skippedNoCity: 0,
    skippedNoDescription: 0,
    skippedNoImage: 0,
    skippedNoSlug: 0,
  };

  /* ---------------------------------------------------------- Categories */

  const categoryBySlug = new Map();
  for (const [slug, meta] of Object.entries(CATEGORY_META)) {
    let category = await Category.findOne({ slug });
    if (!category) {
      stats.categoriesCreated += 1;
      if (!dryRun) {
        category = await Category.create({
          slug,
          name: meta.name,
          icon: meta.icon,
          colorAccent: meta.colorAccent,
        });
      }
    }
    if (category) categoryBySlug.set(slug, category._id);
  }

  /* -------------------------------------------------------------- States */

  const assignmentByWikidata = new Map(cityData.assignments.map((a) => [a.wikidata, a]));
  const regionsInPlay = new Set(enriched.records.map((r) => r.region?.name).filter(Boolean));

  const stateByRegionName = new Map();
  for (const regionName of regionsInPlay) {
    const canonical = STATE_NAME_OVERRIDES[regionName] ?? regionName;
    const slug = slugify(canonical);

    let state = await State.findOne({ slug });
    if (!state) {
      const sample = enriched.records.find((r) => r.region?.name === regionName);
      const region = REGION_BY_STATE[regionName];
      if (!region) {
        console.warn(`  no region grouping for "${regionName}" — skipping the whole state`);
        continue;
      }

      stats.statesCreated += 1;
      const draft = {
        name: canonical,
        slug,
        type: sample?.region?.kind === 'union-territory' ? 'union-territory' : 'state',
        region,
        /**
         * Unpublished, exactly like the destinations beneath it.
         *
         * The first run of this import created states and cities as published
         * while their destinations were drafts, which put 25 empty states and
         * 924 empty cities on the public site — every one of them a link to a
         * page with nothing on it. "Nothing reaches the public site until a
         * human acts" has to cover the taxonomy too, not just destinations.
         */
        published: false,
      };

      /**
       * A dry run still needs an in-memory State so the cities and
       * destinations beneath it can be counted. `new State()` allocates an _id
       * without touching the database — without it the dry run reported 1,832
       * destinations as having no city purely because their state had not been
       * created yet.
       */
      state = dryRun ? new State(draft) : await State.create(draft);
    }
    if (state) stateByRegionName.set(regionName, state);
  }

  /* -------------------------------------------------------------- Cities */

  const cityByWikidata = new Map();
  for (const city of cityData.cities) {
    const state = stateByRegionName.get(city.region?.name);
    if (!state) continue;

    const slug = slugify(city.name);
    let record = await City.findOne({ slug, state: state._id });

    if (!record) {
      stats.citiesCreated += 1;
      const draft = {
        name: city.name,
        slug,
        state: state._id,
        coordinates: city.coordinates
          ? { type: 'Point', coordinates: [city.coordinates.longitude, city.coordinates.latitude] }
          : undefined,
        // Unpublished for the same reason as States above.
        published: false,
      };

      // As with State: unsaved instance in a dry run, so the counts are real.
      record = dryRun ? new City(draft) : await City.create(draft);
    }
    if (record) cityByWikidata.set(city.wikidataId, record);
  }

  /* -------------------------------------------------- Destinations */

  for (const record of enriched.records) {
    const wikidata = record.externalIds?.wikidata;

    // Required by the schema, and never invented to get past validation.
    if (!record.description || !record.shortDescription) {
      stats.skippedNoDescription += 1;
      continue;
    }

    const assignment = assignmentByWikidata.get(wikidata);
    const city = assignment?.city ? cityByWikidata.get(assignment.city.wikidataId) : null;
    if (!city) {
      stats.skippedNoCity += 1;
      continue;
    }

    const images = (record.images ?? [])
      .map((image) => ({ image, ingested: imageMap.images[image.commonsUrl] }))
      .filter(({ image, ingested }) => ingested && image.licence && !image.unusable)
      .map(({ image, ingested }, index) => ({
        url: ingested.url,
        storageKey: ingested.storageKey,
        alt: altTextFor(record.name, index),
        credit: creditFor({ ...image, ...ingested }),
        sourceUrl: sourceUrlFor(ingested, image),
        /**
         * Capped to the schema's 200 chars. Commons `Artist` values are
         * free-form wiki markup and some carry an entire permission statement;
         * the photographer's name is at the front, so a head-truncation keeps
         * the part attribution actually depends on.
         */
        artist: trimField(ingested.artist ?? image.artist, 200),
        licence: trimField(ingested.licence ?? image.licence, 60),
        licenceUrl: image.licenceUrl ?? null,
        isPrimary: index === 0,
      }));

    if (images.length === 0) {
      stats.skippedNoImage += 1;
      continue;
    }

    const existing = await Destination.findOne({ 'externalIds.wikidata': wikidata });

    /**
     * Some Wikidata labels are in the local script — one Andhra temple is
     * labelled only in Telugu — and `slugify` correctly yields an empty string,
     * which the schema rejects. The English Wikipedia article title is the
     * honest Latin-script name for the same entity, so it is preferred over
     * transliterating the label ourselves or dropping the record.
     */
    const displayName = slugify(record.name)
      ? record.name
      : (record.descriptionSource?.title ?? record.name);

    if (!slugify(displayName)) {
      stats.skippedNoSlug += 1;
      continue;
    }

    const payload = {
      name: displayName,
      city: city._id,
      category: categoryBySlug.get(record.category),
      shortDescription: record.shortDescription.slice(0, 300),
      description: record.description,
      coordinates: record.coordinates
        ? { type: 'Point', coordinates: [record.coordinates.longitude, record.coordinates.latitude] }
        : undefined,
      images,
      tags: record.tags ?? [],
      externalIds: record.externalIds,
      sourceTier: record.sourceTier ?? null,
      popularity: record.popularity ?? 'emerging',
      tourismScore: record.tourismScore ?? null,
      descriptionSource: record.descriptionSource ?? null,
      sources: record.descriptionSource
        ? [
            {
              label: `Wikipedia — ${record.descriptionSource.title}`,
              url: record.descriptionSource.url,
              tier: 3,
              type: 'wikipedia',
              accessedAt: record.descriptionSource.accessedAt,
            },
          ]
        : [],
      /**
       * Never published, never verified by an import. Both stay false until a
       * human reviews the record in the admin interface.
       */
      verified: false,
      published: false,
    };

    if (existing) {
      stats.destinationsUpdated += 1;
      if (!dryRun) {
        // Only fill gaps — hand-written content always wins.
        for (const [key, value] of Object.entries(payload)) {
          const current = existing[key];
          const isEmpty =
            current === undefined ||
            current === null ||
            (Array.isArray(current) && current.length === 0);
          if (isEmpty) existing[key] = value;
        }
        await existing.save();
      }
      continue;
    }

    stats.destinationsCreated += 1;
    if (!dryRun) {
      try {
        await Destination.create(payload);
      } catch (error) {
        stats.destinationsCreated -= 1;
        console.warn(`  ${record.name}: ${error.message.slice(0, 140)}`);
      }
    }
  }

  /* ------------------------------------------------- Cached counters */

  /**
   * The denormalised `cityCount` / `destinationCount` fields exist so listing
   * pages avoid a per-row aggregation, which means an import that adds 948
   * cities without refreshing them leaves every state advertising stale
   * numbers. `npm run db:verify` catches this and fails, correctly — it failed
   * on the first run of this import for exactly that reason.
   *
   * These count PUBLISHED records only, so the figures stay honest about what a
   * visitor can actually see.
   */
  if (!dryRun) {
    const [states, cities, categories] = await Promise.all([
      State.find({}, { _id: 1 }).lean(),
      City.find({}, { _id: 1 }).lean(),
      Category.find({}, { _id: 1 }).lean(),
    ]);

    for (const { _id } of states) await State.recomputeCounts(_id);
    for (const { _id } of cities) await City.recomputeCounts(_id);
    for (const { _id } of categories) await Category.recomputeCounts(_id);

    console.log(
      `Recomputed counters for ${states.length} states, ${cities.length} cities, ` +
        `${categories.length} categories.\n`,
    );
  }

  /* -------------------------------------------------------------- Report */

  console.log('='.repeat(64));
  console.log(dryRun ? 'WOULD CHANGE' : 'IMPORTED');
  console.log('='.repeat(64));
  console.log(`  states created        : ${stats.statesCreated}`);
  console.log(`  categories created    : ${stats.categoriesCreated}`);
  console.log(`  cities created        : ${stats.citiesCreated}`);
  console.log(`  destinations created  : ${stats.destinationsCreated}`);
  console.log(`  destinations updated  : ${stats.destinationsUpdated}`);
  console.log('');
  console.log('  SKIPPED, not padded to fit the schema:');
  console.log(`    no city             : ${stats.skippedNoCity}`);
  console.log(`    no description      : ${stats.skippedNoDescription}`);
  console.log(`    no usable image     : ${stats.skippedNoImage}`);
  console.log(`    no usable slug      : ${stats.skippedNoSlug}`);

  if (!dryRun) {
    console.log('\nEvery imported destination is verified:false and published:false.');
    console.log('Nothing is visible on the public site until an editor publishes it.');
  }

  await disconnectDatabase();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await disconnectDatabase();
  } catch {
    /* already closed */
  }
  process.exitCode = 1;
});
