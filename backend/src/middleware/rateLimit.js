import rateLimit from 'express-rate-limit';
import env from '../config/env.js';
import { sendError } from '../utils/apiResponse.js';

/** Shared 429 response so rate limiting matches the standard error envelope. */
const handler = (req, res) =>
  sendError(res, { statusCode: 429, message: 'Too many requests. Please try again later.' });

const base = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
  // Rate limiting is noise during automated tests; disable it there only.
  skip: () => env.isTest,
};

/** Broad protection for the whole public API surface. */
export const generalLimiter = rateLimit({
  ...base,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
});

/**
 * Login brute-force protection. Deliberately strict, and counts only failures
 * so a legitimate admin logging in repeatedly is never locked out.
 */
export const authLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
});

/** Throttles admin write operations. */
export const adminWriteLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 30,
});
