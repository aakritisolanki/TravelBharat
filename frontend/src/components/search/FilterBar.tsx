'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { Category, CitySummary, StateSummary } from '@/types/api';

/**
 * Composable state / city / category filters (PRD §15).
 *
 * URL SEARCH PARAMS ARE THE ONLY STATE.
 * Changing a filter pushes a new URL; the server component re-renders with new
 * data. No client state library, no duplicated source of truth. Filters become
 * shareable and bookmarkable for free, and the back button behaves correctly.
 */

interface FilterBarProps {
  states?: StateSummary[];
  cities?: CitySummary[];
  categories?: Category[];
  /** Params fixed by the route (e.g. state on a state page) and not editable here. */
  locked?: ('state' | 'city' | 'category')[];
}

export function FilterBar({ states, cities, categories, locked = [] }: FilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());

    if (value) next.set(key, value);
    else next.delete(key);

    // Changing a filter must reset paging, or the user lands on page 4 of a
    // result set that now has one page.
    next.delete('page');

    // Narrowing by state invalidates any city chosen under the previous one.
    if (key === 'state') next.delete('city');

    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const active = {
    state: params.get('state') ?? '',
    city: params.get('city') ?? '',
    category: params.get('category') ?? '',
    sort: params.get('sort') ?? '',
  };

  const activeCount = [active.state, active.city, active.category].filter(Boolean).length;

  // Only offer cities within the selected state — offering all of them would
  // let the user build a filter combination that returns nothing.
  const availableCities = active.state
    ? cities?.filter((city) => city.state.slug === active.state)
    : cities;

  return (
    <div className="rounded-card border-line border bg-white p-4">
      <div className="flex flex-wrap items-end gap-3">
        {states && !locked.includes('state') && (
          <Select
            label="State or UT"
            value={active.state}
            onChange={(value) => setParam('state', value)}
            options={states.map((s) => ({ value: s.slug, label: s.name }))}
            placeholder="All states"
          />
        )}

        {cities && !locked.includes('city') && (
          <Select
            label="City"
            value={active.city}
            onChange={(value) => setParam('city', value)}
            options={(availableCities ?? []).map((c) => ({ value: c.slug, label: c.name }))}
            placeholder="All cities"
            disabled={(availableCities ?? []).length === 0}
          />
        )}

        {categories && !locked.includes('category') && (
          <Select
            label="Category"
            value={active.category}
            onChange={(value) => setParam('category', value)}
            options={categories.map((c) => ({ value: c.slug, label: c.name }))}
            placeholder="All categories"
          />
        )}

        <Select
          label="Sort"
          value={active.sort}
          onChange={(value) => setParam('sort', value)}
          options={[
            { value: 'name', label: 'Name (A–Z)' },
            { value: 'name-desc', label: 'Name (Z–A)' },
            { value: 'popular', label: 'Most viewed' },
            { value: 'newest', label: 'Recently added' },
          ]}
          placeholder="Default"
        />

        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => router.push(pathname, { scroll: false })}
            className="text-clay-700 hover:bg-clay-50 inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm"
          >
            <X size={15} aria-hidden="true" />
            Clear {activeCount} filter{activeCount === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  const id = `filter-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`;

  return (
    <div className="flex min-w-[10rem] flex-1 flex-col gap-1 sm:flex-none">
      <label htmlFor={id} className="text-ink-500 text-xs font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'border-line-strong text-ink-900 h-10 rounded-md border bg-white px-3 text-sm',
          'disabled:bg-sand-100 disabled:text-ink-400 disabled:cursor-not-allowed',
        )}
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

export default FilterBar;
