import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin | TravelBharat' },
  // Reinforces the robots.txt rule and the X-Robots-Tag set in proxy.ts.
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Admin section shell.
 *
 * Intentionally thin: the authenticated chrome lives in the `(dashboard)`
 * route group, so the login page can sit under /admin without inheriting a
 * navigation bar it has no session to populate.
 */
export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return <>{children}</>;
}
