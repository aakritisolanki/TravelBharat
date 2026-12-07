import Link from 'next/link';
import { adminFetch } from '@/lib/admin-api';
import { DestinationForm } from '../DestinationForm';
import { createDestination } from '../../../actions';

export const metadata = { title: 'New destination' };

export default async function NewDestinationPage() {
  /**
   * Cities are no longer fetched here. There are 948 of them and the API pages
   * at 60, so a prefetched list could never hold the one you want; the form's
   * CityPicker searches on demand instead. Categories are a fixed set of eight
   * and stay prefetched.
   */
  const categories = await adminFetch<{ _id: string; name: string }[]>('/admin/categories')
    .then((r) => r.data)
    .catch(() => []);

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
          categories={categories}
          submitLabel="Create destination"
        />
      </div>
    </div>
  );
}
