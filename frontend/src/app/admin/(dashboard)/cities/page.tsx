import { adminFetch } from '@/lib/admin-api';
import { Pagination } from '@/components/ui';
import { CityForm } from '../TaxonomyForms';
import { ActionButton } from '../ActionButton';
import { deleteCity } from '../../actions';
import type { CitySummary, StateSummary } from '@/types/api';

export const metadata = { title: 'Cities' };

/** Query values arrive as `string | string[]`; take the first. */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminCitiesPage({ searchParams }: PageProps<'/admin/cities'>) {
  const params = await searchParams;

  const page = Math.max(1, Number.parseInt(first(params.page) ?? '1', 10) || 1);
  const search = first(params.search);
  const state = first(params.state);

  /**
   * Paged, searchable and filterable rather than a flat list.
   *
   * The import took this collection from 25 cities to 948, against an API page
   * cap of 60. The previous version fetched one page and printed
   * "{cities.length} records", so it both hid 888 cities and misreported the
   * total as 60.
   */
  const [listResult, states] = await Promise.all([
    adminFetch<CitySummary[]>('/admin/cities', {
      query: { page, limit: 50, search, state },
    }).catch(() => null),
    adminFetch<StateSummary[]>('/admin/states', { query: { limit: 60 } })
      .then((r) => r.data)
      .catch(() => []),
  ]);

  if (!listResult) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        Could not load cities. Your account may not have administrator access.
      </div>
    );
  }

  const cities = listResult.data;
  const meta = listResult.meta;

  const buildHref = (target: number) => {
    const next = new URLSearchParams();
    if (search) next.set('search', search);
    if (state) next.set('state', state);
    if (target > 1) next.set('page', String(target));
    const query = next.toString();
    return query ? `/admin/cities?${query}` : '/admin/cities';
  };

  return (
    <div>
      <h1 className="text-3xl">Cities</h1>
      <p className="text-ink-500 mt-2">
        {meta?.total ?? cities.length} {search || state ? 'matching records' : 'records'}
      </p>

      {/* GET form: filters live in the URL, so a filtered view is shareable
          and survives a reload. */}
      <form method="get" className="border-line rounded-card mt-6 border bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label htmlFor="city-search" className="text-ink-700 mb-1.5 block text-sm font-medium">
              Search by name
            </label>
            <input
              id="city-search"
              type="search"
              name="search"
              defaultValue={search ?? ''}
              placeholder="Jaipur"
              className="border-line-strong text-ink-900 w-full rounded-md border bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="min-w-44">
            <label htmlFor="city-state" className="text-ink-700 mb-1.5 block text-sm font-medium">
              State
            </label>
            <select
              id="city-state"
              name="state"
              defaultValue={state ?? ''}
              className="border-line-strong text-ink-900 w-full rounded-md border bg-white px-3 py-2 text-sm"
            >
              <option value="">All states</option>
              {states.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="bg-clay-700 rounded-md px-4 py-2 text-sm font-medium text-white"
          >
            Filter
          </button>
        </div>
      </form>

      <div className="mt-6">
        <CityForm states={states} />
      </div>

      <div className="border-line rounded-card mt-8 overflow-x-auto border bg-white">
        <table className="w-full min-w-[36rem] text-sm">
          <caption className="sr-only">Cities</caption>
          <thead className="bg-sand-100 border-line border-b">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                City
              </th>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                State
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Destinations
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {cities.map((city) => (
              <tr key={city._id} className="border-line border-b last:border-0">
                <td className="text-ink-900 px-4 py-3 font-medium">{city.name}</td>
                <td className="text-ink-500 px-4 py-3">{city.state?.name ?? '—'}</td>
                <td className="text-ink-500 px-4 py-3 text-right tabular-nums">
                  {city.destinationCount}
                </td>
                <td className="px-4 py-3 text-right">
                  <ActionButton
                    action={deleteCity.bind(null, city._id)}
                    label="Delete"
                    variant="danger"
                    confirm={`Delete “${city.name}”? This only succeeds if it has no destinations.`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination page={meta?.page ?? 1} totalPages={meta?.totalPages ?? 1} buildHref={buildHref} />

      <p className="text-ink-400 mt-4 text-xs">
        Moving a city to another state also moves every destination in it, and both states&rsquo;
        counters are recalculated.
      </p>
    </div>
  );
}
