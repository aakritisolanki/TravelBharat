import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import crypto from 'node:crypto';

import env from '../config/env.js';
import logger from '../config/logger.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User, State, City, Category, Destination, USER_ROLES } from '../models/index.js';
import { toGeoPoint } from '../models/schemas/geoPoint.schema.js';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'data');

/**
 * Seeds the development dataset.
 *
 * Idempotent by design: records are matched on their natural key (slug, scoped
 * by parent where relevant) and updated in place, so running it repeatedly does
 * not duplicate anything. Pass `--fresh` to drop the seeded collections first.
 *
 * CONTENT ACCURACY (PRD §31, ARCHITECTURE.md R-2)
 * Everything seeded here is marked `verified: false` and carries a `sources`
 * array. Nothing is presented as verified, because no human has checked it.
 * Volatile values — current entry fees and opening hours — are seeded as null
 * rather than guessed; a wrong price is worse than an absent one. Verification
 * is a deliberate human action performed through the admin dashboard.
 */

const args = new Set(process.argv.slice(2));
const FRESH = args.has('--fresh');

async function loadJson(filename) {
  return JSON.parse(await readFile(join(DATA_DIR, filename), 'utf8'));
}

/**
 * Loads the Wikimedia image cache produced by `npm run images:fetch`.
 *
 * Kept as a build-time cache rather than fetched during seeding, so seeding
 * works offline, is deterministic, and does not hit Wikimedia on every re-run.
 */
/**
 * Map of source URL to the copy we ingested into our own storage.
 *
 * Destinations point at OUR url, not Wikimedia's, so browsing the site never
 * touches an external host. The original is retained as `sourceUrl` because
 * the CC licences require attribution and a link to the source.
 */
async function loadImageMap() {
  try {
    const raw = JSON.parse(await readFile(join(DATA_DIR, 'image-map.json'), 'utf8'));
    return raw.images ?? {};
  } catch {
    logger.warn(
      'No image-map.json — destinations will point directly at the upstream image host, ' +
        'which rate-limits. Run `npm run images:ingest` first.',
    );
    return {};
  }
}

async function loadImageCache() {
  try {
    const raw = JSON.parse(await readFile(join(DATA_DIR, 'images.json'), 'utf8'));
    return raw.destinations ?? {};
  } catch {
    logger.warn(
      'No images.json found — destinations will be seeded with placeholder graphics. Run `npm run images:fetch` for real photographs.',
    );
    return {};
  }
}

/**
 * Builds gallery entries from real Wikimedia photographs.
 *
 * ATTRIBUTION IS NOT OPTIONAL. Nearly every image is CC BY or CC BY-SA, which
 * requires naming the author, stating the licence and linking to the source.
 * All three are written into every record, and any image whose licence could
 * not be read was already discarded by the fetch script rather than used
 * unattributed.
 *
 * Falls back to the generated SVG placeholders when a destination has no
 * cached images, so the gallery is never empty.
 */
function buildImages(entry, cached, categorySlug, cityName, stateName, imageMap = {}) {
  const photos = cached?.images ?? [];

  if (photos.length === 0) {
    return [
      {
        url: `/placeholders/${categorySlug}-1.svg`,
        alt: `${entry.name} in ${cityName}, ${stateName}`,
        caption: entry.shortDescription,
        credit: 'Placeholder graphic — no licensed photograph available yet.',
        isPrimary: true,
      },
    ];
  }

  return photos.map((photo, index) => {
    const sourceUrl = photo.url.split('?')[0];
    const ingested = imageMap[sourceUrl];

    return {
      // Prefer our own stored copy. Falling back to the upstream URL keeps a
      // not-yet-ingested image visible rather than blank, but it is the
      // rate-limited path and the seed logs a warning when the map is absent.
      url: ingested?.url ?? sourceUrl,

      // Prefer the file's own description, which describes THIS photograph;
      // fall back to naming the destination, which is always accurate.
      alt:
        photo.description && photo.description.length > 15
          ? photo.description.slice(0, 200)
          : `${entry.name} in ${cityName}, ${stateName}`,
      caption: index === 0 ? entry.shortDescription : photo.description || undefined,

      // Attribution is unchanged by rehosting. CC BY and BY-SA require the
      // author, the licence and a link to the original, and rehosting the
      // bytes does not relax that — if anything it makes it more important.
      credit: `${photo.artist} — ${photo.licence}, via Wikimedia Commons`.slice(0, 200),
      license: photo.licence ?? null,
      sourceUrl: photo.sourcePage,

      isPrimary: index === 0,
    };
  });
}

async function seedCategories() {
  const rows = await loadJson('categories.json');
  const bySlug = new Map();

  for (const row of rows) {
    const doc = (await Category.findOne({ slug: row.slug })) ?? new Category();
    Object.assign(doc, row);
    await doc.save();
    bySlug.set(row.slug, doc);
  }

  logger.info(`Categories seeded: ${bySlug.size}`);
  return bySlug;
}

async function seedStates() {
  const rows = await loadJson('states.json');
  const bySlug = new Map();

  for (const row of rows) {
    const doc = (await State.findOne({ slug: row.slug })) ?? new State();
    Object.assign(doc, row);
    await doc.save();
    bySlug.set(row.slug, doc);
  }

  logger.info(`States seeded: ${bySlug.size}`);
  return bySlug;
}

async function seedCities(statesBySlug) {
  const rows = await loadJson('cities.json');
  const bySlug = new Map();

  for (const row of rows) {
    const state = statesBySlug.get(row.state);
    if (!state) throw new Error(`City "${row.name}" references unknown state "${row.state}"`);

    const { latitude, longitude, state: _stateSlug, ...rest } = row;

    // City slugs are unique per state, so the lookup must be scoped by state.
    const doc = (await City.findOne({ slug: row.slug, state: state._id })) ?? new City();
    Object.assign(doc, rest, {
      state: state._id,
      coordinates: toGeoPoint(latitude, longitude),
    });
    await doc.save();
    bySlug.set(row.slug, doc);
  }

  logger.info(`Cities seeded: ${bySlug.size}`);
  return bySlug;
}

async function seedDestinations(statesBySlug, citiesBySlug, categoriesBySlug) {
  const rows = await loadJson('destinations.json');
  const imageCache = await loadImageCache();
  const imageMap = await loadImageMap();
  const bySlug = new Map();

  // Pass 1 — create or update every destination without its nearby links,
  // because those reference destinations that may not exist yet.
  for (const row of rows) {
    const city = citiesBySlug.get(row.city);
    if (!city) throw new Error(`Destination "${row.name}" references unknown city "${row.city}"`);

    const category = categoriesBySlug.get(row.category);
    if (!category) {
      throw new Error(`Destination "${row.name}" references unknown category "${row.category}"`);
    }

    const state = [...statesBySlug.values()].find((s) => s._id.equals(city.state));

    const {
      latitude,
      longitude,
      imageCount: _imageCount,
      city: _citySlug,
      category: _categorySlug,
      nearbyAttractions: _nearby,
      ...rest
    } = row;

    const doc =
      (await Destination.findOne({ slug: row.slug, city: city._id })) ?? new Destination();

    Object.assign(doc, rest, {
      city: city._id,
      // The model's pre-validate hook re-derives `state` from the city and is
      // the authority; this is set only so the intent is explicit here.
      state: city.state,
      category: category._id,
      coordinates: toGeoPoint(latitude, longitude),
      images: buildImages(
        row,
        imageCache[row.slug],
        row.category,
        city.name,
        state?.name ?? '',
        imageMap,
      ),
      entryFee: {
        indian: null,
        foreign: null,
        note: 'Entry fees change periodically and are not recorded here. Confirm with the site operator or the relevant state tourism department before travelling.',
      },
      timings: {
        open: null,
        close: null,
        closedOn: row.timings?.closedOn ?? [],
        note:
          row.timings?.note ??
          'Opening hours are not recorded here and vary seasonally. Confirm before travelling.',
      },
      published: row.published ?? true,
      // Never seeded as verified — see the note at the top of this file.
      verified: false,
      verifiedBy: null,
      verifiedAt: null,
    });

    await doc.save();
    bySlug.set(row.slug, doc);
  }

  // Pass 2 — resolve the curated nearby-attraction slugs to ids.
  let linkCount = 0;
  for (const row of rows) {
    if (!row.nearbyAttractions?.length) continue;

    const doc = bySlug.get(row.slug);
    const ids = [];

    for (const slug of row.nearbyAttractions) {
      const target = bySlug.get(slug);
      if (!target) {
        logger.warn(`"${row.name}" lists unknown nearby attraction "${slug}" — skipped`);
        continue;
      }
      ids.push(target._id);
    }

    doc.nearbyAttractions = ids;
    await doc.save(); // The pre-validate hook strips any self-reference.
    linkCount += ids.length;
  }

  logger.info(`Destinations seeded: ${bySlug.size} (${linkCount} nearby links)`);
  return bySlug;
}

/**
 * Recomputes every cached counter from the source of truth, rather than
 * incrementing as we go. Slower, but it means a re-run repairs any drift.
 */
async function recomputeAllCounts() {
  const [states, cities, categories] = await Promise.all([
    State.find().select('_id').lean(),
    City.find().select('_id').lean(),
    Category.find().select('_id').lean(),
  ]);

  await Promise.all([
    ...states.map((s) => State.recomputeCounts(s._id)),
    ...cities.map((c) => City.recomputeCounts(c._id)),
    ...categories.map((c) => Category.recomputeCounts(c._id)),
  ]);

  logger.info('Cached counters recomputed');
}

/**
 * Creates the initial admin account.
 *
 * The password is NEVER hardcoded. It comes from SEED_ADMIN_PASSWORD, or is
 * generated randomly and printed once. An existing account is left untouched,
 * so re-seeding cannot silently reset a password you have already changed.
 */
async function seedAdminUser() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@travelbharat.local').toLowerCase();
  const existing = await User.findOne({ email });

  if (existing) {
    logger.info(`Admin user already exists (${email}) — left unchanged`);
    return;
  }

  const provided = process.env.SEED_ADMIN_PASSWORD;
  const password = provided ?? crypto.randomBytes(12).toString('base64url');

  await User.create({
    name: process.env.SEED_ADMIN_NAME ?? 'TravelBharat Admin',
    email,
    password,
    role: USER_ROLES.ADMIN,
  });

  if (provided) {
    logger.info(`Admin user created: ${email} (password taken from SEED_ADMIN_PASSWORD)`);
  } else {
    // Written to stdout deliberately: this is the only time it can be read.
    console.warn(
      [
        '',
        '='.repeat(72),
        '  ADMIN ACCOUNT CREATED — this password is shown once and not stored.',
        `  Email:    ${email}`,
        `  Password: ${password}`,
        '  Set SEED_ADMIN_PASSWORD in .env to choose your own instead.',
        '='.repeat(72),
        '',
      ].join('\n'),
    );
  }
}

async function dropSeededCollections() {
  // Users are deliberately NOT dropped: --fresh should reset content, not
  // destroy an admin account and its password.
  await Promise.all([
    Destination.deleteMany({}),
    City.deleteMany({}),
    State.deleteMany({}),
    Category.deleteMany({}),
  ]);
  logger.warn('Existing content collections dropped (--fresh)');
}

async function run() {
  if (env.isProduction && FRESH) {
    throw new Error('Refusing to run --fresh against NODE_ENV=production');
  }

  await connectDatabase();

  if (FRESH) await dropSeededCollections();

  const categories = await seedCategories();
  const states = await seedStates();
  const cities = await seedCities(states);
  await seedDestinations(states, cities, categories);
  await recomputeAllCounts();
  await seedAdminUser();

  const [stateCount, cityCount, categoryCount, destinationCount, publishedCount, verifiedCount] =
    await Promise.all([
      State.countDocuments(),
      City.countDocuments(),
      Category.countDocuments(),
      Destination.countDocuments(),
      Destination.countDocuments({ published: true }),
      Destination.countDocuments({ verified: true }),
    ]);

  logger.info(
    {
      states: stateCount,
      cities: cityCount,
      categories: categoryCount,
      destinations: destinationCount,
      published: publishedCount,
      unpublished: destinationCount - publishedCount,
      verified: verifiedCount,
      unverified: destinationCount - verifiedCount,
    },
    'Seed complete',
  );

  await disconnectDatabase();
}

run().catch(async (err) => {
  logger.fatal({ err }, 'Seed failed');
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
