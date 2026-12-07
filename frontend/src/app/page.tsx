import { apiFetch, ApiError } from '@/lib/api';

/**
 * Phase 2 placeholder homepage.
 *
 * Its only job is to prove the frontend/backend wiring end to end: this is a
 * server component, so the fetch below runs on the Next.js server against the
 * Express API during render. The real homepage is built in Phase 5.
 */

interface HealthPayload {
  status: string;
  uptimeSeconds: number;
  database: string;
  timestamp: string;
}

// Never cache a health probe.
export const dynamic = 'force-dynamic';

async function getApiHealth(): Promise<
  { ok: true; payload: HealthPayload } | { ok: false; reason: string }
> {
  try {
    const { data } = await apiFetch<HealthPayload>('/health', { revalidate: false });
    return { ok: true, payload: data };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof ApiError ? error.message : 'Unexpected error',
    };
  }
}

export default async function HomePage() {
  const health = await getApiHealth();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header>
        <p className="text-sm font-medium tracking-widest text-neutral-500 uppercase">
          Phase 2 — Project Initialization
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight">TravelBharat</h1>
        <p className="mt-3 text-lg text-neutral-600 dark:text-neutral-400">
          Explore India, one destination at a time.
        </p>
      </header>

      <section
        aria-labelledby="status-heading"
        className="rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
      >
        <h2 id="status-heading" className="text-sm font-semibold tracking-wide uppercase">
          API connection
        </h2>

        {health.ok ? (
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-neutral-500">Status</dt>
            <dd className="font-medium text-green-700 dark:text-green-500">
              {health.payload.status}
            </dd>

            <dt className="text-neutral-500">Database</dt>
            <dd className="font-medium">{health.payload.database}</dd>

            <dt className="text-neutral-500">API uptime</dt>
            <dd className="font-medium">{health.payload.uptimeSeconds}s</dd>
          </dl>
        ) : (
          <p className="mt-4 text-sm text-red-700 dark:text-red-400">
            Could not reach the API — {health.reason}. Start it with{' '}
            <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs dark:bg-neutral-900">
              npm run dev:api
            </code>
            .
          </p>
        )}
      </section>

      <p className="text-sm text-neutral-500">
        Content pages, search and the admin dashboard are built in later phases.
      </p>
    </main>
  );
}
