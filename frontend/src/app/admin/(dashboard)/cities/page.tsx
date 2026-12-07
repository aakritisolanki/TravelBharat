import { adminFetch } from '@/lib/admin-api';
import { CityForm } from '../TaxonomyForms';
import { ActionButton } from '../ActionButton';
import { deleteCity } from '../../actions';
import type { CitySummary, StateSummary } from '@/types/api';

export const metadata = { title: 'Cities' };

export default async function AdminCitiesPage() {
  const [cities, states] = await Promise.all([
    adminFetch<CitySummary[]>('/admin/cities', { query: { limit: 60 } })
      .then((r) => r.data)
      .catch(() => null),
    adminFetch<StateSummary[]>('/admin/states', { query: { limit: 60 } })
      .then((r) => r.data)
      .catch(() => []),
  ]);

  if (!cities) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        Could not load cities. Your account may not have administrator access.
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl">Cities</h1>
      <p className="text-ink-500 mt-2">{cities.length} records</p>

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

      <p className="text-ink-400 mt-4 text-xs">
        Moving a city to another state also moves every destination in it, and both states&rsquo;
        counters are recalculated.
      </p>
    </div>
  );
}
