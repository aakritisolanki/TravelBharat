import mongoose from 'mongoose';

/**
 * Test database.
 *
 * Prefers a real MongoDB when one is reachable (fast, and closest to
 * production), and otherwise starts an in-memory server automatically.
 *
 * WHY THE FALLBACK EXISTS
 * The suite originally required the Docker container on port 27018. When
 * Docker stopped, all 160 tests failed for a reason that had nothing to do
 * with the code — and the same would happen in CI, where there is no Docker
 * Desktop at all. Test infrastructure that depends on a developer's local
 * daemon is infrastructure that will be switched off the moment it is
 * inconvenient. This makes `npm test` work anywhere with no setup.
 *
 * Override with MONGODB_TEST_URI to force a specific server.
 */

const PREFERRED_URI =
  process.env.MONGODB_TEST_URI ?? 'mongodb://localhost:27018/travelbharat_test';

/** Held so it can be stopped in teardown; null when a real server was used. */
let memoryServer = null;

/** Resolved URI, exported for diagnostics. */
export let TEST_URI = PREFERRED_URI;

async function canReach(uri) {
  try {
    // A short timeout: this is a availability probe, not a connection attempt
    // we intend to keep.
    const probe = await mongoose.createConnection(uri, {
      serverSelectionTimeoutMS: 1500,
    }).asPromise();
    await probe.close();
    return true;
  } catch {
    return false;
  }
}

export async function connectTestDb() {
  if (await canReach(PREFERRED_URI)) {
    TEST_URI = PREFERRED_URI;
  } else {
    // Imported lazily so the dependency is only loaded when it is needed.
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({ instance: { dbName: 'travelbharat_test' } });
    TEST_URI = memoryServer.getUri('travelbharat_test');
    console.warn(`No MongoDB at ${PREFERRED_URI} — using an in-memory server for this run.`);
  }

  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 10_000 });

  // Guard against ever pointing the suite at a real database: the teardown
  // below drops everything.
  const dbName = mongoose.connection.name;
  if (!dbName.includes('test')) {
    await mongoose.disconnect();
    throw new Error(
      `Refusing to run tests against database "${dbName}" — name must contain "test"`,
    );
  }

  return mongoose.connection;
}

/**
 * Builds every declared index before assertions run.
 *
 * Mongoose creates indexes asynchronously in the background, so without this a
 * uniqueness test can pass simply because the unique index does not exist yet.
 */
export async function buildIndexes(models) {
  await Promise.all(models.map((model) => model.init()));
}

export async function clearCollections() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
}

export async function dropTestDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
