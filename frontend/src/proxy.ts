import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/session';

/**
 * Admin route guard.
 *
 * NOTE: `proxy.ts` is Next 16's replacement for `middleware.ts`; the old
 * filename is deprecated.
 *
 * THIS IS NOT A SECURITY BOUNDARY. It only checks whether a session cookie is
 * *present*, never whether it is valid — it cannot, without a database round
 * trip on every request. Its job is to redirect signed-out users straight to
 * the login page instead of flashing an empty dashboard.
 *
 * The real checks are, in order:
 *   1. the admin layout, which calls /auth/me server-side and redirects if the
 *      token does not verify or the account is inactive;
 *   2. the Express API, which authenticates and authorises every single
 *      /admin request and is the only boundary that actually matters.
 *
 * A forged cookie gets past this file and is rejected by both of those.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  // Signed in and heading for the login page — send them to the dashboard.
  if (pathname === '/admin/login' && hasSession) {
    return NextResponse.redirect(new URL('/admin', request.url));
  }

  if (pathname.startsWith('/admin') && pathname !== '/admin/login' && !hasSession) {
    const loginUrl = new URL('/admin/login', request.url);
    // Preserve where they were going so login can return them there.
    loginUrl.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.next();

  // Belt and braces alongside the robots.txt rule: admin pages must never be
  // indexed, even if a crawler reaches one directly.
  if (pathname.startsWith('/admin')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*'],
};
