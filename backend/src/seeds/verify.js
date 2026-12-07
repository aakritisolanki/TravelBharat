import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User, State, City, Category, Destination } from '../models/index.js';

/**
 * Data integrity checker.
 *
 * Run with `npm run db:verify`. Reports on referential integrity, cached
 * counter accuracy, index presence and content-quality invariants, then exits
 * non-zero if anything failed — so it is usable as a CI gate, not just as a
 * report to read.
 *
 * This exists because MongoDB does not enforce foreign keys: the guarantees
 * live in application code, and application code needs checking.
 */

let failures = 0;

function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(
    `  ${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(44)} ${actual}${ok ? '' : ` (expected ${expected})`}`,
  );
}

function report(label, value) {
  console.log(`  ....  ${label.padEnd(44)} ${value}`);
}

function section(title) {
  console.log(`\n${title}`);
}

async function checkCounts() {
  section('COLLECTION COUNTS');
  for (const [name, model] of Object.entries({ State, City, Category, Destination, User })) {
    report(name, await model.countDocuments());
  }
}

async function checkIndexes() {
  section('INDEXES');

  const expected = {
    destinations: [
      'city_1_slug_1',
      'coordinates_2dsphere',
      'destination_text_search',
      'state_1_city_1_category_1_published_1',
    ],
    cities: ['state_1_slug_1', 'coordinates_2dsphere'],
    states: ['slug_1', 'name_1'],
    users: ['email_1'],
  };

  for (const [collection, required] of Object.entries(expected)) {
    const present = (await mongoose.connection.db.collection(collection).indexes()).map(
      (i) => i.name,
    );
    for (const name of required) {
      check(`${collection}.${name}`, present.includes(name), true);
    }
  }

  // Uniqueness is the property that actually protects the URL contract.
  const destIndexes = await Destination.collection.indexes();
  check(
    'destinations.city_1_slug_1 is unique',
    destIndexes.find((i) => i.name === 'city_1_slug_1')?.unique === true,
    true,
  );
}

async function checkDuplicates() {
  section('DUPLICATE NATURAL KEYS (seed idempotency)');

  const groups = [
    ['State', State, { slug: '$slug' }],
    ['Category', Category, { slug: '$slug' }],
    ['City', City, { state: '$state', slug: '$slug' }],
    ['Destination', Destination, { city: '$city', slug: '$slug' }],
  ];

  for (const [label, model, key] of groups) {
    const dupes = await model.aggregate([
      { $group: { _id: key, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ]);
    check(`${label} duplicate keys`, dupes.length, 0);
  }
}

async function checkReferentialIntegrity() {
  section('REFERENTIAL INTEGRITY');

  const [stateIds, cityIds, categoryIds, destIds] = await Promise.all([
    State.distinct('_id'),
    City.distinct('_id'),
    Category.distinct('_id'),
    Destination.distinct('_id'),
  ]);

  check(
    'cities with a dangling state',
    await City.countDocuments({ state: { $nin: stateIds } }),
    0,
  );
  check(
    'destinations with a dangling state',
    await Destination.countDocuments({ state: { $nin: stateIds } }),
    0,
  );
  check(
    'destinations with a dangling city',
    await Destination.countDocuments({ city: { $nin: cityIds } }),
    0,
  );
  check(
    'destinations with a dangling category',
    await Destination.countDocuments({ category: { $nin: categoryIds } }),
    0,
  );
  check(
    'dangling nearbyAttractions references',
    await Destination.countDocuments({ nearbyAttractions: { $elemMatch: { $nin: destIds } } }),
    0,
  );

  // The denormalised `state` must always agree with the city it belongs to.
  const mismatch = await Destination.aggregate([
    { $lookup: { from: 'cities', localField: 'city', foreignField: '_id', as: 'c' } },
    { $unwind: '$c' },
    { $match: { $expr: { $ne: ['$state', '$c.state'] } } },
    { $count: 'n' },
  ]);
  check('destination.state disagreeing with its city', mismatch[0]?.n ?? 0, 0);

  // A self-reference would make the detail page link to itself.
  // Uses the raw driver: Mongoose casts $expr operands against the schema and
  // would try to parse the literal '$_id' as an ObjectId.
  const selfRef = await Destination.collection.countDocuments({
    $expr: { $in: ['$_id', '$nearbyAttractions'] },
  });
  check('self-referencing nearbyAttractions', selfRef, 0);
}

async function checkCachedCounters() {
  section('CACHED COUNTER ACCURACY');

  let drift = 0;

  for (const state of await State.find().lean()) {
    const [cities, destinations] = await Promise.all([
      City.countDocuments({ state: state._id, published: true }),
      Destination.countDocuments({ state: state._id, published: true }),
    ]);
    if (state.cityCount !== cities || state.destinationCount !== destinations) {
      console.log(
        `  FAIL  ${state.name}: cached ${state.cityCount}/${state.destinationCount}, actual ${cities}/${destinations}`,
      );
      drift += 1;
    }
  }

  for (const city of await City.find().lean()) {
    const actual = await Destination.countDocuments({ city: city._id, published: true });
    if (city.destinationCount !== actual) {
      console.log(`  FAIL  ${city.name}: cached ${city.destinationCount}, actual ${actual}`);
      drift += 1;
    }
  }

  for (const category of await Category.find().lean()) {
    const actual = await Destination.countDocuments({ category: category._id, published: true });
    if (category.destinationCount !== actual) {
      console.log(
        `  FAIL  ${category.name}: cached ${category.destinationCount}, actual ${actual}`,
      );
      drift += 1;
    }
  }

  check('records with counter drift', drift, 0);
}

async function checkContentQuality() {
  section('CONTENT QUALITY (PRD §25, §31)');

  const total = await Destination.countDocuments();

  check(
    'destinations missing a source citation',
    await Destination.countDocuments({ sources: { $size: 0 } }),
    0,
  );
  check(
    'images missing alt text',
    await Destination.countDocuments({ images: { $elemMatch: { alt: { $in: [null, ''] } } } }),
    0,
  );
  check(
    'destinations with no images',
    await Destination.countDocuments({ images: { $size: 0 } }),
    0,
  );
  /**
   * The real invariant is NOT "nothing is verified" — admins verify records
   * through the dashboard, and that count is expected to grow. It is that
   * verification always carries an audit trail: a `verified` record with no
   * `verifiedBy` could only have come from seeding or a direct database write,
   * which is exactly the fabricated verification PRD §18 forbids.
   */
  check(
    'destinations verified without an audit trail',
    await Destination.countDocuments({
      verified: true,
      $or: [{ verifiedBy: null }, { verifiedBy: { $exists: false } }],
    }),
    0,
  );
  check(
    'destinations with a guessed entry fee',
    await Destination.countDocuments({ 'entryFee.indian': { $ne: null } }),
    0,
  );

  // Licensing. Nearly every seeded photograph is CC BY or CC BY-SA, which
  // requires naming the author, stating the licence and linking to the source.
  // Publishing one without attribution is a licence breach, so these are hard
  // failures rather than warnings.
  check(
    'photographs missing an attribution credit',
    await Destination.countDocuments({
      images: { $elemMatch: { url: /wikimedia/, credit: { $in: [null, ''] } } },
    }),
    0,
  );
  check(
    'photographs missing a source link',
    await Destination.countDocuments({
      images: { $elemMatch: { url: /wikimedia/, sourceUrl: { $in: [null, ''] } } },
    }),
    0,
  );

  const [withPhotos, onPlaceholders, imageTotals] = await Promise.all([
    Destination.countDocuments({ 'images.url': /wikimedia/ }),
    Destination.countDocuments({ 'images.url': /placeholders/ }),
    Destination.aggregate([
      { $project: { n: { $size: '$images' } } },
      { $group: { _id: null, total: { $sum: '$n' } } },
    ]),
  ]);

  report('total destinations', total);
  report(
    'verified by an editor',
    await Destination.countDocuments({ verified: true, verifiedBy: { $ne: null } }),
  );
  report('with licensed photographs', withPhotos);
  report('falling back to placeholders', onPlaceholders);
  report('total images', imageTotals[0]?.total ?? 0);
  report('published', await Destination.countDocuments({ published: true }));
  report('unpublished (draft)', await Destination.countDocuments({ published: false }));
  report('featured', await Destination.countDocuments({ featured: true }));
  report('lesser-known', await Destination.countDocuments({ lesserKnown: true }));
  report('with coordinates', await Destination.countDocuments({ coordinates: { $exists: true } }));
  report(
    'with curated nearby links',
    await Destination.countDocuments({ 'nearbyAttractions.0': { $exists: true } }),
  );
}

async function checkQueries() {
  section('INDEX-BACKED QUERY SMOKE TESTS');

  for (const term of ['Jaipur', 'unesco', 'backwaters', 'monastery', 'fort']) {
    const n = await Destination.countDocuments({ $text: { $search: term }, published: true });
    if (n === 0) failures += 1;
    console.log(`  ${n > 0 ? 'PASS' : 'FAIL'}  text search "${term}"`.padEnd(52), `${n} results`);
  }

  const amer = await Destination.findOne({ slug: 'amer-fort' });
  if (!amer?.coordinates) {
    failures += 1;
    console.log('  FAIL  amer-fort has no coordinates for the geo test');
    return;
  }

  const near = await Destination.find({
    coordinates: { $near: { $geometry: amer.coordinates, $maxDistance: 25_000 } },
    published: true,
    _id: { $ne: amer._id },
  })
    .select('name')
    .lean();

  console.log(
    `  ${near.length > 0 ? 'PASS' : 'FAIL'}  $near within 25 km of Amer Fort`.padEnd(52),
    near.map((d) => d.name).join(', ') || '(none)',
  );
  if (near.length === 0) failures += 1;
}

async function showSample() {
  section('SAMPLE RECORD');

  const amer = await Destination.findOne({ slug: 'amer-fort' })
    .populate('state', 'name slug')
    .populate('city', 'name slug')
    .populate('category', 'name slug')
    .populate('nearbyAttractions', 'name');

  if (!amer) {
    console.log('  (amer-fort not found)');
    return;
  }

  report('name', amer.name);
  report('public URL', `/india/${amer.state.slug}/${amer.city.slug}/${amer.slug}`);
  report('category', amer.category.name);
  report('coordinates [lng, lat]', JSON.stringify(amer.coordinates.coordinates));
  report('images', `${amer.images.length} (primary alt: "${amer.primaryImage.alt}")`);
  report('nearby', amer.nearbyAttractions.map((d) => d.name).join(', '));
  report('sources', amer.sources.map((s) => s.label).join('; '));
  report('verified / published', `${amer.verified} / ${amer.published}`);
}

async function run() {
  await connectDatabase();

  await checkCounts();
  await checkIndexes();
  await checkDuplicates();
  await checkReferentialIntegrity();
  await checkCachedCounters();
  await checkContentQuality();
  await checkQueries();
  await showSample();

  console.log(
    `\n${failures === 0 ? 'All integrity checks passed.' : `${failures} check(s) FAILED.`}\n`,
  );

  await disconnectDatabase();
  process.exit(failures === 0 ? 0 : 1);
}

run().catch(async (err) => {
  console.error(err);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
