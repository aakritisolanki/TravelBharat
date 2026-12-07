import Link from 'next/link';
import { adminFetch } from '@/lib/admin-api';
import { DestinationForm } from '../DestinationForm';
import { createDestination } from '../../../actions';

export const metadata = { title: 'New destination' };

interface CityOption {
  _id: string;
  name: string;
  state: { name: string };
}

export default async function NewDestinationPage() {
  // Both lists come from the admin endpoints so unpublished cities are
  // selectable — you often add destinations before publishing the city.
  const [cities, categories] = await Promise.all([
    adminFetch<CityOption[]>('/admin/cities', { query: { limit: 60 } })
      .then((r) => r.data)
      .catch(() => []),
    adminFetch<{ _id: string; name: string }[]>('/admin/categories')
      .then((r) => r.data)
      .catch(() => []),
  ]);

  return (
    <div className="max-w-3xl">
      <Link href="/admin/destinations" className="text-ink-500 hover:text-clay-700 text-sm">
        ← Back to destinations
      </Link>

      <h1 className="mt-4 text-3xl">New destination</h1>
      <p className="text-ink-500 mt-2">
        New records are created as unpublished drafts and unverified, so nothing reaches the public
        site until it has been reviewed.
      </p>

      <div className="mt-8">
        <DestinationForm
          action={createDestination}
          cities={cities}
          categories={categories}
          submitLabel="Create destination"
        />
      </div>
    </div>
  );
}
