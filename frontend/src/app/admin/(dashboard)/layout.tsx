import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/admin-api';
import { AdminNav } from './AdminNav';
import { logout } from '../actions';

/**
 * Authenticated admin shell.
 *
 * This is the second of the three protection layers (ARCHITECTURE.md §7.1).
 * `proxy.ts` only checked that a cookie exists; this calls /auth/me, so a
 * forged, expired or revoked token — or a deactivated account — is caught here
 * and redirected out. The Express API remains the boundary that actually
 * enforces access on every request.
 */
export default async function DashboardLayout({ children }: LayoutProps<'/admin'>) {
  const user = await getCurrentUser();

  if (!user) redirect('/admin/login');

  return (
    <div className="bg-sand-100 min-h-screen">
      <header className="border-line border-b bg-white">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="font-display text-lg font-semibold">
              Travel<span className="text-clay-600">Bharat</span>
            </Link>
            <span className="bg-sand-200 text-ink-700 rounded px-2 py-0.5 text-xs font-medium">
              Admin
            </span>
          </div>

          <div className="flex items-center gap-4">
            <Link href="/" className="text-ink-500 hover:text-clay-700 hidden text-sm sm:block">
              View site
            </Link>

            <div className="text-right">
              <p className="text-ink-900 text-sm leading-tight font-medium">{user.name}</p>
              <p className="text-ink-400 text-xs capitalize">{user.role}</p>
            </div>

            <form action={logout}>
              <button
                type="submit"
                className="border-line-strong text-ink-700 hover:bg-sand-100 rounded-md border px-3 py-1.5 text-sm"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>

        <AdminNav role={user.role} />
      </header>

      <main className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8">{children}</main>
    </div>
  );
}
