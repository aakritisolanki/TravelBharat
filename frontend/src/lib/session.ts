import 'server-only';
import { cookies } from 'next/headers';

/**
 * Admin session handling.
 *
 * The JWT lives in a SAME-ORIGIN httpOnly cookie set by this app, not by the
 * API. Two consequences, both deliberate (ARCHITECTURE.md §7.3):
 *
 *  - The token is never readable by browser JavaScript, so an XSS bug cannot
 *    steal the session.
 *  - Because the cookie is same-origin it can use SameSite=Lax, which blocks
 *    cross-site requests from carrying it. That removes CSRF structurally
 *    rather than mitigating it with tokens.
 *
 * `server-only` makes importing this from a client component a build error.
 */

export const SESSION_COOKIE = 'tb_admin_session';

const EIGHT_HOURS = 8 * 60 * 60;

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function setSessionToken(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: EIGHT_HOURS,
  });
}

export async function clearSessionToken(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
