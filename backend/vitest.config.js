import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Suites share one MongoDB and clear collections between tests, so running
    // files in parallel would let them delete each other's fixtures.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      // Request logging is noise in test output; the app still logs in dev.
      LOG_LEVEL: 'silent',
    },
  },
});
