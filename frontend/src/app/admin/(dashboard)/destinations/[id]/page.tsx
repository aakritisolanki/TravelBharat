import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';

import { adminFetch, getCurrentUser } from '@/lib/admin-api';
import { ApiError } from '@/lib/api';
import { Badge } from '@/components/ui';
import { destinationHref, type DestinationDetail } from '@/types/api';
import { DestinationForm } from '../DestinationForm';
import { ActionButton } from '../../ActionButton';
import { updateDestination, setVerified, setPublished, removeImage } from '../../../actions';

export const metadata = { title: 'Edit destination' };

interface CityOption {
  _id: string;
  name: string;
  state: { name: string };
}

export default async function EditDestinationPage({
  params,
}: PageProps<'/admin/destinations/[id]'>) {
  const { id } = await params;

  let destination: DestinationDetail;
  try {
    destination = (await adminFetch<DestinationDetail>(`/admin/destinations/${id}`)).data;
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  const [user, cities, categories] = await Promise.all([
    getCurrentUser(),
    adminFetch<CityOption[]>('/admin/cities', { query: { limit: 60 } })
      .then((r) => r.data)
      .catch(() => []),
    adminFetch<{ _id: string; name: string }[]>('/admin/categories')
      .then((r) => r.data)
      .catch(() => []),
  ]);

  const isAdmin = user?.role === 'admin';

  // The action signature is (id, prevState, formData); bind the id so the form
  // sees the (prevState, formData) shape useActionState expects.
  const action = updateDestination.bind(null, destination._id);

  return (
    <div className="max-w-3xl">
      <Link href="/admin/destinations" className="text-ink-500 hover:text-clay-700 text-sm">
        ← Back to destinations
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl">{destination.name}</h1>
          <p className="text-ink-500 mt-1">
            {destination.city.name}, {destination.state.name}
          </p>
        </div>

        {destination.published && (
          <Link
            href={destinationHref(destination)}
            target="_blank"
            rel="noopener noreferrer"
            className="border-line-strong hover:bg-sand-100 inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-2 text-sm"
          >
            View live
            <ExternalLink size={13} aria-hidden="true" />
          </Link>
        )}
      </div>

      {/* Moderation controls sit outside the form: they take effect
          immediately and must not be bundled with unsaved field edits. */}
      <section
        aria-labelledby="moderation"
        className="border-line rounded-card mt-6 border bg-white p-5"
      >
        <h2 id="moderation" className="text-ink-500 text-sm font-semibold tracking-wide uppercase">
          Moderation
        </h2>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          {destination.published ? <Badge tone="success">Published</Badge> : <Badge>Draft</Badge>}
          {destination.verified ? (
            <Badge tone="indigo">Verified</Badge>
          ) : (
            <Badge tone="clay">Unverified</Badge>
          )}

          <div className="flex flex-wrap gap-2">
            <ActionButton
              action={setPublished.bind(null, destination._id, !destination.published)}
              label={destination.published ? 'Unpublish' : 'Publish'}
            />
            {isAdmin && (
              <ActionButton
                action={setVerified.bind(null, destination._id, !destination.verified)}
                label={destination.verified ? 'Remove verification' : 'Mark as verified'}
                variant={destination.verified ? 'secondary' : 'primary'}
              />
            )}
          </div>
        </div>

        {!isAdmin && (
          <p className="text-ink-400 mt-3 text-xs">
            Verification requires an administrator account.
          </p>
        )}

        {destination.sources && destination.sources.length > 0 && (
          <div className="mt-4">
            <p className="text-ink-500 text-xs font-medium">Check against these sources:</p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {destination.sources.map((source) => (
                <li key={source.label}>
                  {source.url ? (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-clay-700 underline"
                    >
                      {source.label}
                    </a>
                  ) : (
                    <span className="text-ink-500">{source.label}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Images */}
      <section
        aria-labelledby="images"
        className="border-line rounded-card mt-6 border bg-white p-5"
      >
        <h2 id="images" className="text-ink-500 text-sm font-semibold tracking-wide uppercase">
          Images ({destination.images.length})
        </h2>

        {destination.images.length === 0 ? (
          <p className="text-ink-500 mt-3 text-sm">No images yet.</p>
        ) : (
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {destination.images.map((image) => (
              <li key={image._id} className="border-line flex gap-3 rounded-md border p-3">
                <Image
                  src={image.url}
                  alt={image.alt}
                  width={96}
                  height={72}
                  className="bg-sand-100 h-[72px] w-24 shrink-0 rounded object-cover"
                />
                <div className="min-w-0 flex-1">
                  {image.isPrimary && <Badge tone="clay">Primary</Badge>}
                  <p className="text-ink-700 mt-1 line-clamp-2 text-xs">{image.alt}</p>
                  {image.credit && (
                    <p className="text-ink-400 mt-1 line-clamp-1 text-[11px]">{image.credit}</p>
                  )}
                  <div className="mt-2">
                    <ActionButton
                      action={removeImage.bind(null, destination._id, image._id!)}
                      label="Remove"
                      variant="danger"
                      confirm="Remove this image?"
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="text-ink-400 mt-4 text-xs">
          Images require alt text and, for anything licensed, a credit and source link. Both are
          enforced by the API.
        </p>
      </section>

      <div className="mt-8">
        <DestinationForm
          action={action}
          destination={destination}
          cities={cities}
          categories={categories}
          submitLabel="Save changes"
        />
      </div>
    </div>
  );
}
