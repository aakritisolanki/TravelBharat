import Link from 'next/link';
import {
  ShieldCheck,
  ShieldAlert,
  EyeOff,
  Eye,
  MapPin,
  Building2,
  Tag,
  Layers,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin-api';
import { cn } from '@/lib/cn';

interface AdminStats {
  states: number;
  unionTerritories: number;
  cities: number;
  categories: number;
  destinations: number;
  totalDestinations: number;
  publishedDestinations: number;
  unpublishedDestinations: number;
  verifiedDestinations: number;
  unverifiedDestinations: number;
  inactiveCategories: number;
  activeUsers: number;
}

export const metadata = { title: 'Dashboard' };

export default async function AdminDashboard() {
  let stats: AdminStats | null = null;
  let error: string | null = null;

  try {
    stats = (await adminFetch<AdminStats>('/admin/stats')).data;
  } catch {
    error = 'Could not load dashboard statistics.';
  }

  if (error || !stats) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        {error}
      </div>
    );
  }

  const verifiedPct =
    stats.totalDestinations > 0
      ? Math.round((stats.verifiedDestinations / stats.totalDestinations) * 100)
      : 0;

  return (
    <div>
      <h1 className="text-3xl">Dashboard</h1>
      <p className="text-ink-500 mt-2">Catalogue overview and moderation queue.</p>

      {/* Content totals */}
      <section aria-labelledby="totals" className="mt-8">
        <h2 id="totals" className="text-ink-500 text-sm font-semibold tracking-wide uppercase">
          Catalogue
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={<MapPin size={18} />}
            label="States & UTs"
            value={stats.states + stats.unionTerritories}
          />
          <StatCard icon={<Building2 size={18} />} label="Cities" value={stats.cities} />
          <StatCard
            icon={<Layers size={18} />}
            label="Destinations"
            value={stats.totalDestinations}
          />
          <StatCard icon={<Tag size={18} />} label="Categories" value={stats.categories} />
        </div>
      </section>

      {/* Moderation — the numbers that PRD §31's accuracy target depends on. */}
      <section aria-labelledby="moderation" className="mt-10">
        <h2 id="moderation" className="text-ink-500 text-sm font-semibold tracking-wide uppercase">
          Moderation
        </h2>

        <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={<ShieldCheck size={18} />}
            label="Verified"
            value={stats.verifiedDestinations}
            tone="success"
          />
          <StatCard
            icon={<ShieldAlert size={18} />}
            label="Unverified"
            value={stats.unverifiedDestinations}
            tone={stats.unverifiedDestinations > 0 ? 'warn' : 'default'}
            href="/admin/destinations?verified=false"
          />
          <StatCard
            icon={<Eye size={18} />}
            label="Published"
            value={stats.publishedDestinations}
          />
          <StatCard
            icon={<EyeOff size={18} />}
            label="Drafts"
            value={stats.unpublishedDestinations}
            href="/admin/destinations?published=false"
          />
        </div>

        <div className="border-line rounded-card mt-6 border bg-white p-5">
          <div className="flex items-baseline justify-between">
            <h3 className="font-sans text-sm font-medium">Content verification progress</h3>
            <p className="text-ink-500 text-sm tabular-nums">
              {stats.verifiedDestinations} of {stats.totalDestinations} ({verifiedPct}%)
            </p>
          </div>

          <div
            className="bg-sand-200 mt-3 h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuenow={verifiedPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Percentage of destinations verified"
          >
            <div
              className="bg-success-600 h-full rounded-full"
              style={{ width: `${verifiedPct}%` }}
            />
          </div>

          <p className="text-ink-500 mt-3 text-xs">
            Seeded content ships unverified by design. Verification is a human check against the
            sources listed on each destination — it is not inferred from the data.
          </p>
        </div>
      </section>

      <section aria-labelledby="quick" className="mt-10">
        <h2 id="quick" className="text-ink-500 text-sm font-semibold tracking-wide uppercase">
          Quick actions
        </h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/admin/destinations/new"
            className="bg-clay-600 hover:bg-clay-700 rounded-md px-4 py-2 text-sm font-medium text-white"
          >
            Add destination
          </Link>
          <Link
            href="/admin/destinations?verified=false"
            className="border-line-strong hover:bg-sand-100 rounded-md border bg-white px-4 py-2 text-sm"
          >
            Review unverified ({stats.unverifiedDestinations})
          </Link>
          <Link
            href="/admin/destinations?published=false"
            className="border-line-strong hover:bg-sand-100 rounded-md border bg-white px-4 py-2 text-sm"
          >
            Review drafts ({stats.unpublishedDestinations})
          </Link>
        </div>
      </section>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  tone = 'default',
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone?: 'default' | 'success' | 'warn';
  href?: string;
}) {
  const body = (
    <>
      <span
        className={cn(
          'mb-3 inline-flex h-9 w-9 items-center justify-center rounded-md',
          tone === 'success' && 'bg-success-50 text-success-600',
          tone === 'warn' && 'bg-clay-50 text-clay-600',
          tone === 'default' && 'bg-sand-100 text-ink-500',
        )}
        aria-hidden="true"
      >
        {icon}
      </span>
      <p className="text-ink-500 text-sm">{label}</p>
      <p className="font-display mt-0.5 text-3xl font-semibold tabular-nums">{value}</p>
    </>
  );

  const className = cn(
    'border-line rounded-card block border bg-white p-5',
    href && 'hover:border-line-strong transition-colors duration-150',
  );

  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
