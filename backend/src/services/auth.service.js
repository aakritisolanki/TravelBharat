import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import env from '../config/env.js';
import { User } from '../models/index.js';
import { UnauthorizedError } from '../utils/AppError.js';

/**
 * A valid bcrypt hash of a value nobody knows, used to burn roughly the same
 * CPU time when the email does not exist as when it does. Without it, a failed
 * login returns measurably faster for unknown emails, which leaks whether an
 * account exists.
 */
const DUMMY_HASH = bcrypt.hashSync('timing-equalisation-placeholder', 12);

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

/**
 * Options for the session cookie.
 *
 * httpOnly keeps it out of reach of any script, so an XSS bug cannot steal the
 * session. SameSite=Lax blocks cross-site form posts, which is what makes the
 * BFF proxy architecture CSRF-safe (ARCHITECTURE.md §7.3).
 */
export function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000,
  };
}

/**
 * Authenticates an admin.
 *
 * Returns an identical error for "no such user", "wrong password" and
 * "deactivated account" so the response cannot be used to enumerate accounts.
 *
 * @param {string} email
 * @param {string} password
 */
export async function login(email, password) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    throw new UnauthorizedError('Invalid email or password');
  }

  const matches = await user.comparePassword(password);
  if (!matches || !user.isActive) {
    throw new UnauthorizedError('Invalid email or password');
  }

  user.lastLoginAt = new Date();
  await user.save();

  return { user, token: signToken(user) };
}
