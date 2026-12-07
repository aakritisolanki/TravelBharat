import mongoose from 'mongoose';
import request from 'supertest';

/**
 * NODE_ENV must be set BEFORE the app is loaded.
 *
 * This benchmark fires well over 500 requests from one address, which would
 * otherwise trip the general rate limiter (100 per window) partway through and
 * turn the results into a wall of 429s. The limiter is skipped under
 * NODE_ENV=test.
 *
 * Static `import` statements are hoisted and would evaluate config/env.js
 * before this assignment ran, so everything that reads the environment is
 * imported dynamically below.
 */
process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'silent';

const { createApp } = await import('../src/app.js');
const { State, City, Category, Destination } = await import('../src/models/index.js');
const { toGeoPoint } = await import('../src/models/schemas/geoPoint.schema.js');

/**
 * API performance benchmark (PRD §26, Phase 8).
 *
 * Run with `npm run perf`.
 *
 * WHAT THIS MEASURES, AND WHAT IT DOES NOT
 * It measures the application layer: query construction, index selection,
 * population, projection and serialisation, at a dataset size well beyond the
 * seeded one. It does NOT measure production disk I/O or network latency —
 * against an in-memory MongoDB those are absent. Treat the numbers as a
 * regression baseline for our own code, not as a production SLA.
 *
 * The dataset is deliberately larger than the real seed (1,000 destinations
 * against 62), because the interesting failure modes — unindexed sorts,
 * unbounded population, deep pagination — only appear at scale.
 */

const DESTINATIONS = 1000;
const CITIES = 40;
const STATES = 12;
const ITERATIONS = 40;
const WARMUP = 8;

const REGIONS = ['north', 'south', 'east', 'west', 'northeast', 'central'];
const CATEGORY_NAMES = ['Heritage', 'Nature', 'Religious', 'Adventure', 'Wildlife', 'Beach'];

let memoryServer = null;

async function connect() {
  const preferred = process.env.MONGODB_TEST_URI ?? 'mongodb://localhost:27018/travelbharat_bench';

  try {
    const probe = await mongoose
      .createConnection(preferred, { serverSelectionTimeoutMS: 1500 })
      .asPromise();
    await probe.close();
    await mongoose.connect(preferred);
    console.log(`Using MongoDB at ${preferred}`);
    return 'real';
  } catch {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({ instance: { dbName: 'travelbharat_bench' } });
    await mongoose.connect(memoryServer.getUri('travelbharat_bench'));
    console.log('No MongoDB reachable — benchmarking against an in-memory server.');
    return 'memory';
  }
}

async function seed() {
  await Promise.all([
    State.deleteMany({}),
    City.deleteMany({}),
    Category.deleteMany({}),
    Destination.deleteMany({}),
  ]);

  const categories = await Category.insertMany(
    CATEGORY_NAMES.map((name, i) => ({
      name,
      slug: name.toLowerCase(),
      sortOrder: i,
      isActive: true,
    })),
  );

  const states = await State.insertMany(
    Array.from({ length: STATES }, (_, i) => ({
      name: `State ${i + 1}`,
      slug: `state-${i + 1}`,
      type: i % 6 === 0 ? 'union-territory' : 'state',
      region: REGIONS[i % REGIONS.length],
      published: true,
      featured: i < 4,
    })),
  );

  const cities = await City.insertMany(
    Array.from({ length: CITIES }, (_, i) => {
      const state = states[i % states.length];
      return {
        name: `City ${i + 1}`,
        slug: `city-${i + 1}`,
        state: state._id,
        published: true,
        coordinates: toGeoPoint(20 + (i % 15), 73 + (i % 12)),
      };
    }),
  );

  const destinations = Array.from({ length: DESTINATIONS }, (_, i) => {
    const city = cities[i % cities.length];
    const category = categories[i % categories.length];
    return {
      name: `Destination ${i + 1}`,
      slug: `destination-${i + 1}`,
      city: city._id,
      state: city.state,
      category: category._id,
      shortDescription: `A benchmark destination number ${i + 1} used to measure list performance.`,
      description: 'Body text. '.repeat(60),
      location: `Location ${i + 1}`,
      coordinates: toGeoPoint(20 + (i % 15) + (i % 7) * 0.01, 73 + (i % 12) + (i % 5) * 0.01),
      images: [{ url: `/placeholders/heritage-1.svg`, alt: `Destination ${i + 1}`, isPrimary: true }],
      tags: ['unesco', 'fort', `tag-${i % 20}`],
      sources: [{ label: 'Benchmark' }],
      /**
       * 19 is coprime with both the city count (40) and the category count
       * (6), so drafts scatter across every city and category.
       *
       * An earlier version used `i % 20`, which shares a factor with the city
       * cycle — the result was that every destination in city-1 was a draft,
       * and the filtered-list and city-detail benchmarks were silently timing
       * empty result sets.
       */
      published: i % 19 !== 0,
      featured: i % 11 === 0,
      lesserKnown: i % 13 === 0,
      viewCount: (i * 7919) % 5000,
    };
  });

  // insertMany bypasses the pre-validate hooks, which is what we want here:
  // the benchmark measures read paths, and the data is already consistent.
  await Destination.insertMany(destinations, { ordered: false });

  await Promise.all([
    State.init(),
    City.init(),
    Category.init(),
    Destination.init(),
  ]);

  const published = await Destination.countDocuments({ published: true });
  console.log(
    `Seeded ${STATES} states, ${CITIES} cities, ${categories.length} categories, ${DESTINATIONS} destinations (${published} published).\n`,
  );
}

function percentile(sorted, p) {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

async function measure(app, label, path, expectedStatus = 200) {
  for (let i = 0; i < WARMUP; i += 1) await request(app).get(path);

  const timings = [];
  let lastStatus = 0;
  let payloadBytes = 0;
  let rowCount = null;

  for (let i = 0; i < ITERATIONS; i += 1) {
    const start = process.hrtime.bigint();
    const res = await request(app).get(path);
    const end = process.hrtime.bigint();

    timings.push(Number(end - start) / 1e6);
    lastStatus = res.status;
    payloadBytes = res.text?.length ?? 0;

    // Timing an endpoint that returns nothing measures nothing. Recording the
    // row count is what caught a seeding bug that left two benchmarks
    // silently measuring empty result sets.
    if (Array.isArray(res.body?.data)) rowCount = res.body.data.length;
    else if (Array.isArray(res.body?.data?.destinations)) {
      rowCount = res.body.data.destinations.length;
    }
  }

  timings.sort((a, b) => a - b);

  return {
    label,
    status: lastStatus,
    rows: rowCount,
    ok: lastStatus === expectedStatus,
    p50: +percentile(timings, 50).toFixed(1),
    p95: +percentile(timings, 95).toFixed(1),
    max: +timings[timings.length - 1].toFixed(1),
    kb: Math.round(payloadBytes / 1024),
  };
}

async function run() {
  const mode = await connect();
  await seed();

  const app = createApp();
  const base = '/api/v1';

  const results = [];
  results.push(await measure(app, 'List destinations (page 1)', `${base}/destinations?limit=12`));
  results.push(await measure(app, 'List destinations (limit 60)', `${base}/destinations?limit=60`));
  results.push(
    await measure(app, 'List destinations (deep page 40)', `${base}/destinations?limit=12&page=40`),
  );
  results.push(
    await measure(
      app,
      'Filtered (state+city+category)',
      `${base}/destinations?state=state-1&city=city-1&category=heritage`,
    ),
  );
  results.push(await measure(app, 'Sort by popularity', `${base}/destinations?sort=popular&limit=12`));
  results.push(await measure(app, 'Text search', `${base}/search?q=Destination&limit=12`));
  results.push(await measure(app, 'Text search (tag)', `${base}/search?q=unesco&limit=12`));
  results.push(await measure(app, 'State detail (+cities+dests)', `${base}/states/state-1`));
  results.push(await measure(app, 'City detail (all dests)', `${base}/cities/state-1/city-1`));
  results.push(await measure(app, 'Category detail', `${base}/categories/heritage`));
  results.push(await measure(app, 'Public stats', `${base}/stats`));
  results.push(await measure(app, 'States list', `${base}/states?limit=60`));

  const sample = await Destination.findOne({ published: true }).lean();
  const state = await State.findById(sample.state).lean();
  const city = await City.findById(sample.city).lean();
  results.push(
    await measure(
      app,
      'Destination detail (by path)',
      `${base}/destinations/${state.slug}/${city.slug}/${sample.slug}`,
    ),
  );
  results.push(await measure(app, 'Nearby (geospatial)', `${base}/destinations/${sample._id}/nearby`));

  console.log(
    `${'ENDPOINT'.padEnd(34)} ${'p50'.padStart(8)} ${'p95'.padStart(8)} ${'max'.padStart(8)} ${'size'.padStart(7)} ${'rows'.padStart(5)}`,
  );
  console.log('-'.repeat(78));

  let slowest = 0;
  const empty = [];

  for (const r of results) {
    slowest = Math.max(slowest, r.p95);
    if (r.rows === 0) empty.push(r.label);

    const flag = !r.ok ? `  <-- HTTP ${r.status}` : r.rows === 0 ? '  <-- EMPTY' : '';
    console.log(
      `${r.label.padEnd(34)} ${`${r.p50}ms`.padStart(8)} ${`${r.p95}ms`.padStart(8)} ${`${r.max}ms`.padStart(8)} ${`${r.kb}KB`.padStart(7)} ${String(r.rows ?? '-').padStart(5)}${flag}`,
    );
  }

  console.log('-'.repeat(78));
  console.log(`Mode: ${mode === 'memory' ? 'in-memory MongoDB' : 'real MongoDB'}`);
  console.log(
    `Dataset: ${DESTINATIONS} destinations · ${ITERATIONS} iterations after ${WARMUP} warmup`,
  );
  console.log(`Slowest p95: ${slowest.toFixed(1)}ms`);

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    console.error(`\n${failed.length} endpoint(s) returned an unexpected status.`);
  }
  if (empty.length > 0) {
    console.error(
      `\n${empty.length} endpoint(s) returned no rows — those timings are meaningless: ${empty.join(', ')}`,
    );
  }

  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  process.exit(failed.length > 0 || empty.length > 0 ? 1 : 0);
}

run().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  if (memoryServer) await memoryServer.stop().catch(() => {});
  process.exit(1);
});
