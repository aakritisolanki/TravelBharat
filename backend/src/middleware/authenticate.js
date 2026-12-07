import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import env from '../config/env.js';
import { User } from '../models/index.js';
import { UnauthorizedError, ForbiddenError } from '../utils/AppError.js';

/** Name of the httpOnly session cookie. */
export const AUTH_COOKIE = 'tb_session';

/**
 * Extracts the token from the httpOnly cookie, falling back to a Bearer header.
 *
 * The cookie is what a browser uses. The Bearer header exists for
 * server-to-server callers — the Next.js BFF proxy (ARCHITECTURE.md §7.3) and
 * the test suite — which have no cookie jar.
 */
function extractToken(req) {
  const fromCookie = req.cookies?.[AUTH_COOKIE];
  if (fromCookie) return fromCookie;

  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();

  return null;
}

/**
 * Verifies the JWT and attaches the current user to `req.user`.
 *
 * THIS IS THE SECURITY BOUNDARY. The Next.js proxy check is a UX convenience
 * and is assumed bypassable; nothing is trusted unless it passed through here.
 */
export async function authenticate(req, _res, next) {
  const token = extractToken(req);
  if (!token) return next(new UnauthorizedError('Authentication required'));

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    // Deliberately uniform: never reveal whether the token was malformed,
    // expired, or signed with the wrong key.
    return next(new UnauthorizedError('Invalid or expired session'));
  }

  /**
   * A token can carry any `sub` its signer chose. Passing a malformed one
   * straight to `findById` makes Mongoose throw a CastError, which the error
   * handler maps to 400 — the wrong answer for a bad credential, and it tells
   * the caller their token parsed but its subject was malformed. Anything that
   * is not a plausible id is simply an invalid session.
   */
  if (!mongoose.isValidObjectId(payload.sub)) {
    return next(new UnauthorizedError('Invalid or expired session'));
  }

  // The user is re-read on every request rather than trusted from the token,
  // so deactivating or demoting an account takes effect immediately instead of
  // waiting for an outstanding token to expire.
  const user = await User.findById(payload.sub);

  if (!user) return next(new UnauthorizedError('Invalid or expired session'));
  if (!user.isActive) return next(new ForbiddenError('This account has been deactivated'));

  req.user = user;
  return next();
}

/**
 * Restricts a route to the given roles. Must run after `authenticate`.
 *
 * @param {...string} roles
 */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new UnauthorizedError('Authentication required'));

    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError('You do not have permission to perform this action'));
    }

    return next();
  };
}

export default authenticate;
