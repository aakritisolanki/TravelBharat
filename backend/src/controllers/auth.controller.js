import * as authService from '../services/auth.service.js';
import { AUTH_COOKIE } from '../middleware/authenticate.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * The token is set as an httpOnly cookie AND returned in the body.
 *
 * The cookie serves browsers. The body token serves the Next.js BFF proxy,
 * which runs server-side and stores it itself (ARCHITECTURE.md §7.3) — it has
 * no cookie jar to receive a Set-Cookie into.
 */
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const { user, token } = await authService.login(email, password);

  res.cookie(AUTH_COOKIE, token, authService.cookieOptions());

  return sendSuccess(res, {
    message: 'Signed in successfully',
    // user.toJSON strips passwordHash unconditionally.
    data: { user, token },
  });
});

export const logout = asyncHandler(async (_req, res) => {
  // Options must match those used to set it, or the browser keeps the cookie.
  res.clearCookie(AUTH_COOKIE, { ...authService.cookieOptions(), maxAge: undefined });
  return sendSuccess(res, { message: 'Signed out successfully', data: null });
});

export const me = asyncHandler(async (req, res) =>
  sendSuccess(res, { message: 'Current user retrieved', data: { user: req.user } }),
);
