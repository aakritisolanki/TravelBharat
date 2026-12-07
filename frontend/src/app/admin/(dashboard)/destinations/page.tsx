import Link from 'next/link';
import Image from 'next/image';
import { ExternalLink } from 'lucide-react';

import { adminFetch, getCurrentUser } from '@/lib/admin-api';
import { Pagination, EmptyState, Badge } from '@/components/ui';
import { destinationHref, type DestinationCard } from '@/types/api';
import { ActionButton } from '../ActionButton';
import { AdminFilters } from './AdminFilters';
import { setVerified, setPublished, deleteDestination } from '../../actions';

export const metadata = { title: 'Destinations' };

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminDestinationsPage({
  searchParams,
}: PageProps<'/admin/destinations'>) {
  const params = await searchParams;

  const page = Math.max(1, Number.parseInt(first(params.page) ?? '1', 10) || 1);
  const published = first(params.published);
  const verified = first(params.verified);
  const state = first(params.state);
  const category = first(params.category);

  const [user, listResult, statesResult, categoriesResult] = await Promise.all([
    getCurrentUser(),
    adminFetch<DestinationCard[]>('/admin/destinations', {
      query: { page, limit: 20, published, verified, state, category, sort: 'name' },
    }).catch(() => null),
    adminFetch<{ slug: string; name: string }[]>('/admin/states', { query: { limit: 60 } }).catch(
      () => null,
    ),
    adminFetch<{ slug: string; name: string }[]>('/admin/categories').catch(() => null),
  ]);

  const isAdmin = user?.role === 'admin';

  if (!listResult) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        Could not load destinations.
      </div>
    );
  }

  const destinations = listResult.data;
  const meta = listResult.meta;

  const buildHref = (target: number) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ published, verified, state, category })) {
      if (value) next.set(key, value);
    }
    if (target > 1) next.set('page', String(target));
    const query = next.toString();
    return query ? `/admin/destinations?${query}` : '/admin/destinations';
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl">Destinations</h1>
          <p className="text-ink-500 mt-2">{meta?.total ?? destinations.length} matching records</p>
        </div>
        <Link
          href="/admin/destinations/new"
          className="bg-clay-600 hover:bg-clay-700 rounded-md px-4 py-2 text-sm font-medium text-white"
        >
          Add destination
        </Link>
      </div>

      <div className="mt-6">
        <AdminFilters states={statesResult?.data ?? []} categories={categoriesResult?.data ?? []} />
      </div>

      {destinations.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="No destinations match those filters"
            description="Try clearing a filter, or add a new destination."
          />
        </div>
      ) : (
        <>
          {/* Desktop: a table. Mobile: cards. PRD §23 asks for an appropriate
              layout per breakpoint, not a horizontally-scrolling table. */}
          <div className="border-line rounded-card mt-6 hidden overflow-hidden border bg-white lg:block">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Destinations, with publication and verification state
              </caption>
              <thead className="bg-sand-100 border-line border-b">
                <tr>
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    Destination
                  </th>
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    Location
                  </th>
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {destinations.map((destination) => (
                  <tr key={destination._id} className="border-line border-b last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {destination.images?.[0] && (
                          <Image
                            src={destination.images[0].url}
                            alt=""
                            width={48}
                            height={36}
                            className="bg-sand-100 h-9 w-12 shrink-0 rounded object-cover"
                          />
                        )}
                        <Link
                          href={`/admin/destinations/${destination._id}`}
                          className="text-ink-900 hover:text-clay-700 font-medium"
                        >
                          {destination.name}
                        </Link>
                      </div>
                    </td>
                    <td className="text-ink-500 px-4 py-3">
                      {destination.city.name}, {destination.state.name}
                    </td>
                    <td className="text-ink-500 px-4 py-3">{destination.category.name}</td>
                    <td className="px-4 py-3">
                      <StatusBadges destination={destination} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-end gap-2">
                        <RowActions destination={destination} isAdmin={isAdmin} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-6 space-y-3 lg:hidden">
            {destinations.map((destination) => (
              <li key={destination._id} className="border-line rounded-card border bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/admin/destinations/${destination._id}`}
                      className="text-ink-900 font-medium"
                    >
                      {destination.name}
                    </Link>
                    <p className="text-ink-500 mt-0.5 text-sm">
                      {destination.city.name}, {destination.state.name} ·{' '}
                      {destination.category.name}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <StatusBadges destination={destination} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <RowActions destination={destination} isAdmin={isAdmin} />
                </div>
              </li>
            ))}
          </ul>

          <Pagination
            page={meta?.page ?? 1}
            totalPages={meta?.totalPages ?? 1}
            buildHref={buildHref}
          />
        </>
      )}
    </div>
  );
}

function StatusBadges({ destination }: { destination: DestinationCard }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {destination.published ? (
        <Badge tone="success">Published</Badge>
      ) : (
        <Badge tone="neutral">Draft</Badge>
      )}
      {destination.verified ? (
        <Badge tone="indigo">Verified</Badge>
      ) : (
        <Badge tone="clay">Unverified</Badge>
      )}
    </div>
  );
}

function RowActions({ destination, isAdmin }: { destination: DestinationCard; isAdmin: boolean }) {
  return (
    <>
      {destination.published && (
        <Link
          href={destinationHref(destination)}
          target="_blank"
          rel="noopener noreferrer"
          className="border-line-strong text-ink-700 hover:bg-sand-100 inline-flex items-center gap-1 rounded-md border bg-white px-2.5 py-1.5 text-xs font-medium"
        >
          View
          <ExternalLink size={11} aria-hidden="true" />
        </Link>
      )}

      <ActionButton
        action={setPublished.bind(null, destination._id, !destination.published)}
        label={destination.published ? 'Unpublish' : 'Publish'}
      />

      {/* Verification is admin-only, so an editor is not shown a control that
          would 403 (PRD §18, and the API enforces it regardless). */}
      {isAdmin && (
        <ActionButton
          action={setVerified.bind(null, destination._id, !destination.verified)}
          label={destination.verified ? 'Unverify' : 'Verify'}
          variant={destination.verified ? 'secondary' : 'primary'}
        />
      )}

      {isAdmin && (
        <ActionButton
          action={deleteDestination.bind(null, destination._id)}
          label="Delete"
          variant="danger"
          confirm={`Delete “${destination.name}”? This cannot be undone.`}
        />
      )}
    </>
  );
}
