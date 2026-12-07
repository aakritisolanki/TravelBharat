import Link from 'next/link';

/**
 * Admin 404.
 *
 * Exists so admin routes resolve their not-found boundary here rather than at
 * the root. Without it, the root 404 — which imports the public header and
 * footer — gets serialised into every admin page's RSC payload, shipping the
 * whole public chrome to a section that never renders it.
 */
export default function AdminNotFound() {
  return (
    <div className="bg-sand-100 flex min-h-screen flex-col items-center justify-center px-5 text-center">
      <p className="font-display text-clay-300 text-5xl">404</p>
      <h1 className="mt-4 text-2xl">Record not found</h1>
      <p className="text-ink-500 mt-2 max-w-sm text-sm">
        This record may have been deleted, or the link may be out of date.
      </p>
      <Link
        href="/admin"
        className="bg-clay-600 hover:bg-clay-700 mt-6 rounded-md px-4 py-2 text-sm font-medium text-white"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
