import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { resetRateLimiters } from '../src/middleware/rateLimit.js';
import { User, State, City, Category, Destination } from '../src/models/index.js';
import { connectTestDb, buildIndexes, clearCollections, dropTestDb } from './setup/testDb.js';
import { createFixtures, ADMIN_PASSWORD } from './helpers/fixtures.js';

/**
 * Rate limiting (PRD §19).
 *
 * Every other suite runs with the limiters disabled — they would otherwise trip
 * within a handful of login cases and make unrelated tests fail. That left
 * brute-force protection as the one security control with no coverage at all,
 * which is precisely how such a control quietly stops working.
 *
 * `RATE_LIMIT_TEST=1` re-enables the limiters. It is set here rather than in
 * the shared vitest config so only this file is affected, and it is read per
 * request by the middleware's `skip` function, so setting it in `beforeAll`
 * takes effect without re-importing the app.
 */

const app = createApp();
const api = (path) => `/api/v1${path}`;

beforeAll(async () => {
  process.env.RATE_LIMIT_TEST = '1';
  await connectTestDb();
  await buildIndexes([User, State, City, Category, Destination]);
}, 60_000);

afterAll(async () => {
  delete process.env.RATE_LIMIT_TEST;
  await dropTestDb();
});

beforeEach(async () => {
  // Counters are per-process and per-IP, so a case that deliberately trips a
  // limiter would otherwise poison every case after it.
  resetRateLimiters();
  await clearCollections();
  await createFixtures();
});

describe('login brute-force protection', () => {
  it('blocks further attempts after repeated failures and answers 429', async () => {
    const attempt = () =>
      request(app)
        .post(api('/auth/login'))
        .send({ email: 'admin@test.local', password: 'wrong-password' });

    const statuses = [];
    // The limiter allows 5 failures per window; the 6th must be refused.
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await attempt()).status);
    }

    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
  }, 30_000);

  it('returns the standard error envelope when rate limited, not a bare body', async () => {
    for (let i = 0; i < 6; i += 1) {
       
      await request(app)
        .post(api('/auth/login'))
        .send({ email: 'admin@test.local', password: 'wrong-password' });
    }

    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: 'wrong-password' });

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      success: false,
      message: expect.stringMatching(/too many requests/i),
    });
  }, 30_000);

  it('exposes standard RateLimit headers so a client can back off', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: 'wrong-password' });

    // draft-7 combines the fields into a single RateLimit header.
    expect(res.headers['ratelimit']).toBeDefined();
    // The deprecated X-RateLimit-* form must not also be emitted.
    expect(res.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('does not count successful logins against the limit', async () => {
    // `skipSuccessfulRequests` means an admin signing in repeatedly — across
    // devices, or after a browser restart — is never locked out.
    for (let i = 0; i < 8; i += 1) {
       
      const res = await request(app)
        .post(api('/auth/login'))
        .send({ email: 'admin@test.local', password: ADMIN_PASSWORD });
      expect(res.status).toBe(200);
    }
  }, 30_000);
});
