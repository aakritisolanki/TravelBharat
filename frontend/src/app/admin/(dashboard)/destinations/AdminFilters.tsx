'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';

/**
 * Moderation filters for the destination table.
 *
 * Like the public filters, these live entirely in the URL — so a link to
 * "unverified destinations in Rajasthan" can be shared with another editor.
 */
export function AdminFilters({
  states,
  categories,
}: {
  states: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page'); // A changed filter invalidates the current page number.

    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const active = {
    published: params.get('published') ?? '',
    verified: params.get('verified') ?? '',
    state: params.get('state') ?? '',
    category: params.get('category') ?? '',
  };

  const count = Object.values(active).filter(Boolean).length;

  return (
    <div className="border-line rounded-card flex flex-wrap items-end gap-3 border bg-white p-4">
      <Select
        label="Publication"
        value={active.published}
        onChange={(v) => setParam('published', v)}
        options={[
          { value: 'true', label: 'Published' },
          { value: 'false', label: 'Draft' },
        ]}
        placeholder="Any"
      />
      <Select
        label="Verification"
        value={active.verified}
        onChange={(v) => setParam('verified', v)}
        options={[
          { value: 'true', label: 'Verified' },
          { value: 'false', label: 'Unverified' },
        ]}
        placeholder="Any"
      />
      <Select
        label="State"
        value={active.state}
        onChange={(v) => setParam('state', v)}
        options={states.map((s) => ({ value: s.slug, label: s.name }))}
        placeholder="All states"
      />
      <Select
        label="Category"
        value={active.category}
        onChange={(v) => setParam('category', v)}
        options={categories.map((c) => ({ value: c.slug, label: c.name }))}
        placeholder="All categories"
      />

      {count > 0 && (
        <button
          type="button"
          onClick={() => router.push(pathname, { scroll: false })}
          className="text-clay-700 hover:bg-clay-50 inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm"
        >
          <X size={15} aria-hidden="true" />
          Clear {count}
        </button>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
}) {
  const id = `admin-filter-${label.toLowerCase()}`;
  return (
    <div className="flex min-w-[9rem] flex-1 flex-col gap-1 sm:flex-none">
      <label htmlFor={id} className="text-ink-500 text-xs font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="border-line-strong text-ink-900 h-10 rounded-md border bg-white px-3 text-sm"
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
