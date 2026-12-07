import { adminFetch } from '@/lib/admin-api';
import { Badge } from '@/components/ui';
import { StateForm } from '../TaxonomyForms';
import { ActionButton } from '../ActionButton';
import { deleteState } from '../../actions';
import type { StateSummary } from '@/types/api';

export const metadata = { title: 'States' };

export default async function AdminStatesPage() {
  const states = await adminFetch<StateSummary[]>('/admin/states', { query: { limit: 60 } })
    .then((r) => r.data)
    .catch(() => null);

  if (!states) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        Could not load states. Your account may not have administrator access.
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl">States &amp; Union Territories</h1>
      <p className="text-ink-500 mt-2">{states.length} records</p>

      <div className="mt-6">
        <StateForm />
      </div>

      <div className="border-line rounded-card mt-8 overflow-x-auto border bg-white">
        <table className="w-full min-w-[42rem] text-sm">
          <caption className="sr-only">States and union territories</caption>
          <thead className="bg-sand-100 border-line border-b">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Name
              </th>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Type
              </th>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Region
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Cities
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
            {states.map((state) => (
              <tr key={state._id} className="border-line border-b last:border-0">
                <td className="text-ink-900 px-4 py-3 font-medium">{state.name}</td>
                <td className="px-4 py-3">
                  {state.type === 'union-territory' ? (
                    <Badge tone="indigo">UT</Badge>
                  ) : (
                    <Badge>State</Badge>
                  )}
                </td>
                <td className="text-ink-500 px-4 py-3 capitalize">{state.region}</td>
                <td className="text-ink-500 px-4 py-3 text-right tabular-nums">
                  {state.cityCount}
                </td>
                <td className="text-ink-500 px-4 py-3 text-right tabular-nums">
                  {state.destinationCount}
                </td>
                <td className="px-4 py-3 text-right">
                  {/* The API refuses with 409 when cities or destinations still
                      reference this state; ActionButton surfaces that message,
                      which names the counts. */}
                  <ActionButton
                    action={deleteState.bind(null, state._id)}
                    label="Delete"
                    variant="danger"
                    confirm={`Delete “${state.name}”? This only succeeds if it has no cities or destinations.`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-ink-400 mt-4 text-xs">
        A state cannot be deleted while cities or destinations still reference it. Move or delete
        those first — the error message will tell you how many are blocking.
      </p>
    </div>
  );
}
