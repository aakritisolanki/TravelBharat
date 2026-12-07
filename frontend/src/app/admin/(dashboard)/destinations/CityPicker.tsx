'use client';

import { useEffect, useId, useState, useTransition } from 'react';
import { searchCities, type CityOption } from './city-search.action';

/**
 * City selector for the destination form.
 *
 * WHY THIS IS NOT A PLAIN SELECT
 * It was one, populated with the first 60 cities. That was fine at 25 cities
 * and is useless at 948 — five states hold more than a single page, and the
 * other 888 cities were simply unreachable through the form.
 *
 * A search box narrows the list, and the results populate a NATIVE `<select>`.
 * The native control is deliberate: it is keyboard accessible, screen-reader
 * announced and mobile-friendly for free, whereas a hand-rolled ARIA combobox
 * is easy to get subtly wrong — an earlier iteration of this admin shipped a
 * `nested-interactive` violation doing exactly that.
 *
 * The currently selected city is always kept in the list, so opening an
 * existing destination and saving it without touching this field cannot
 * silently clear or change its city.
 */
export function CityPicker({
  defaultCity,
  defaultStateName,
  error,
}: {
  /**
   * The destination's current city. Typed loosely because `DestinationDetail`
   * carries `city` as a CityRef (id, name, slug) with the state as a sibling
   * field, not nested inside it.
   */
  defaultCity?: { _id: string; name: string };
  defaultStateName?: string;
  error?: string;
}) {
  const id = useId();
  const [term, setTerm] = useState('');
  const [fetched, setFetched] = useState<CityOption[]>([]);
  const [selected, setSelected] = useState(defaultCity?._id ?? '');
  const [isPending, startTransition] = useTransition();

  const query = term.trim();
  const isSearchable = query.length >= 2;

  /**
   * Debounced so typing "Bengaluru" issues one request rather than nine.
   * The cleanup cancels the pending timer, which is also what prevents an
   * earlier, slower response from overwriting a later one.
   */
  useEffect(() => {
    if (!isSearchable) return;

    const timer = setTimeout(() => {
      startTransition(async () => {
        setFetched(await searchCities(query));
      });
    }, 250);

    return () => clearTimeout(timer);
  }, [query, isSearchable]);

  /**
   * Derived rather than cleared inside the effect. Blanking the list with a
   * setState call in the effect body costs an extra render pass and trips
   * react-hooks/set-state-in-effect; deriving it cannot fall out of sync with
   * the input.
   */
  const results = isSearchable ? fetched : [];

  /**
   * The destination's current city stays selectable even when it is not in the
   * search results — otherwise opening an existing record and saving without
   * touching this field would clear its city.
   */
  const options: CityOption[] = [
    ...(defaultCity && !results.some((c) => c._id === defaultCity._id)
      ? [{ ...defaultCity, state: { name: defaultStateName ?? 'current' } }]
      : []),
    ...results,
  ];

  const describedBy = [`${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  return (
    <div>
      <label htmlFor={`${id}-search`} className="text-ink-700 mb-1.5 block text-sm font-medium">
        City
        <span className="text-danger-600 ml-0.5">*</span>
      </label>

      <input
        id={`${id}-search`}
        type="search"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder="Type at least two letters…"
        aria-describedby={describedBy || undefined}
        className="border-line-strong text-ink-900 mb-2 w-full rounded-md border bg-white px-3 py-2 text-sm"
      />

      <select
        id={`${id}-select`}
        name="city"
        required
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        aria-label="Matching cities"
        aria-invalid={error ? true : undefined}
        className="border-line-strong text-ink-900 w-full rounded-md border bg-white px-3 py-2 text-sm"
      >
        <option value="">Select…</option>
        {options.map((city) => (
          <option key={city._id} value={city._id}>
            {city.name} — {city.state.name}
          </option>
        ))}
      </select>

      {/**
       * A single live region for both states, so a screen reader hears the
       * result count without the message flapping between two containers.
       */}
      <p id={`${id}-hint`} aria-live="polite" className="text-ink-400 mt-1 text-xs">
        {isPending
          ? 'Searching…'
          : isSearchable
            ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}. The state is derived from the city automatically.`
            : 'Search by name to narrow the list. The state is derived from the city automatically.'}
      </p>

      {error && (
        <p id={`${id}-error`} className="text-danger-600 mt-1 text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
