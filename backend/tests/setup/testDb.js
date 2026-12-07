import mongoose from 'mongoose';

/**
 * Integration tests run against a REAL MongoDB, in a database separate from
 * the development one, so a test run can never clobber seeded content.
 *
 * Override with MONGODB_TEST_URI if your MongoDB is somewhere else. Port 27018
 * is the TravelBharat dev container (see ARCHITECTURE.md §18.2).
 */
export const TEST_URI =
  process.env.MONGODB_TEST_URI ?? 'mongodb://localhost:27018/travelbharat_test';

export async function connectTestDb() {
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 5000 });

  // Guard against ever pointing the suite at a real database: the teardown
  // below drops everything.
  const dbName = mongoose.connection.name;
  if (!dbName.includes('test')) {
    await mongoose.disconnect();
    throw new Error(`Refusing to run tests against database "${dbName}" — name must contain "test"`);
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
}
