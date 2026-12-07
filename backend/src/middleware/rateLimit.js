import rateLimit, { MemoryStore } from 'express-rate-limit';
import env from '../config/env.js';
import { sendError } from '../utils/apiResponse.js';

/** Shared 429 response so rate limiting matches the standard error envelope. */
const handler = (req, res) =>
  sendError(res, { statusCode: 429, message: 'Too many requests. Please try again later.' });

/**
 * Rate limiting is noise in most tests — every suite would trip the login
 * limiter within a few cases — so it is disabled under NODE_ENV=test.
 *
 * `RATE_LIMIT_TEST=1` re-enables it for the one suite that exists to prove the
 * limiter actually works. Without that escape hatch the control would be
 * completely untested, which is how brute-force protection quietly rots.
 */
const rateLimitingDisabled = () => env.isTest && process.env.RATE_LIMIT_TEST !== '1';

const base = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
  skip: rateLimitingDisabled,
};

/**
 * Stores are created explicitly rather than left implicit so they can be
 * cleared between test cases. Counters are per-process and per-IP, so without
 * a way to reset them one test that deliberately trips a limiter poisons every
 * later test from the same address — which made the "successful logins are not
 * counted" behaviour impossible to observe.
 *
 * In production nothing calls the reset; a single shared process keeps its
 * counters for the full window, as intended.
 */
const stores = {
  general: new MemoryStore(),
  auth: new MemoryStore(),
  adminWrite: new MemoryStore(),
};

/** Test-only. Clears every limiter's counters. */
export function resetRateLimiters() {
  for (const store of Object.values(stores)) store.resetAll?.();
}

/** Broad protection for the whole public API surface. */
export const generalLimiter = rateLimit({
  ...base,
  store: stores.general,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
});

/**
 * Login brute-force protection. Deliberately strict, and counts only failures
 * so a legitimate admin logging in repeatedly is never locked out.
 */
export const authLimiter = rateLimit({
  ...base,
  store: stores.auth,
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
});

/** Throttles admin write operations. */
export const adminWriteLimiter = rateLimit({
  ...base,
  store: stores.adminWrite,
  windowMs: 60 * 1000,
  limit: 30,
});
