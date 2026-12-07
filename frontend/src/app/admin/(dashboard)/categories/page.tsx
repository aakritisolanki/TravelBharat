import { adminFetch } from '@/lib/admin-api';
import { Badge } from '@/components/ui';
import { CategoryForm } from '../TaxonomyForms';
import { ActionButton } from '../ActionButton';
import { setCategoryActive, deleteCategory } from '../../actions';
import type { Category } from '@/types/api';

export const metadata = { title: 'Categories' };

export default async function AdminCategoriesPage() {
  const categories = await adminFetch<Category[]>('/admin/categories')
    .then((r) => r.data)
    .catch(() => null);

  if (!categories) {
    return (
      <div className="border-danger-600/25 bg-danger-50 text-danger-600 rounded-card border p-6">
        Could not load categories. Your account may not have administrator access.
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl">Categories</h1>
      <p className="text-ink-500 mt-2">
        {categories.length} records. Categories are data, not code — adding one here makes it
        available across the site with no deployment.
      </p>

      <div className="mt-6">
        <CategoryForm />
      </div>

      <div className="border-line rounded-card mt-8 overflow-x-auto border bg-white">
        <table className="w-full min-w-[38rem] text-sm">
          <caption className="sr-only">Destination categories</caption>
          <thead className="bg-sand-100 border-line border-b">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Category
              </th>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Status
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
            {categories.map((category) => (
              <tr key={category._id} className="border-line border-b last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: category.colorAccent ?? 'var(--color-clay-600)' }}
                      aria-hidden="true"
                    />
                    <span className="text-ink-900 font-medium">{category.name}</span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  {category.isActive ? (
                    <Badge tone="success">Active</Badge>
                  ) : (
                    <Badge>Disabled</Badge>
                  )}
                </td>
                <td className="text-ink-500 px-4 py-3 text-right tabular-nums">
                  {category.destinationCount}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    <ActionButton
                      action={setCategoryActive.bind(null, category._id, !category.isActive)}
                      label={category.isActive ? 'Disable' : 'Enable'}
                    />
                    {/* Deleting is only offered as a last resort; the API
                        refuses with 409 while destinations still use it. */}
                    <ActionButton
                      action={deleteCategory.bind(null, category._id)}
                      label="Delete"
                      variant="danger"
                      confirm={`Delete “${category.name}”? Disabling is usually the right choice — deletion only succeeds if no destination uses it.`}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-ink-400 mt-4 text-xs">
        Prefer disabling over deleting. A disabled category disappears from public listings while
        its destinations stay valid; deletion is blocked entirely while any destination references
        it.
      </p>
    </div>
  );
}
