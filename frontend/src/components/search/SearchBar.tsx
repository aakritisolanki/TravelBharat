'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Loader2 } from 'lucide-react';
import { useDebounce } from '@/hooks/useDebounce';
import env from '@/lib/env';
import { cn } from '@/lib/cn';
import { destinationHref, type SearchResults } from '@/types/api';

/** Used when a request fails, so a failure shows "no matches" rather than stale results. */
const emptyResults: SearchResults = {
  destinations: [],
  cities: [],
  states: [],
  categories: [],
};

/**
 * Global search with typeahead.
 *
 * Submitting navigates to /search, which is server-rendered — so results are
 * crawlable and shareable, and the page works with JavaScript disabled. The
 * dropdown here is a progressive enhancement on top of that, not the only way
 * to search.
 *
 * Requests are debounced and each new one aborts the last, so a fast typist
 * cannot have an early response overwrite a later one.
 */
export function SearchBar({
  autoFocus = false,
  placeholder = 'Search destinations, cities, states…',
  size = 'md',
  initialQuery = '',
}: {
  autoFocus?: boolean;
  placeholder?: string;
  size?: 'md' | 'lg';
  initialQuery?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  /**
   * Results are stored WITH the term they belong to, and only rendered when
   * that term matches the current one. This is what makes the stale-result
   * case impossible — the alternative, clearing state in an effect, both
   * causes cascading renders and leaves a window where the previous term's
   * results are shown against the new query.
   */
  const [results, setResults] = useState<{
    term: string;
    data: SearchResults;
    failed?: boolean;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const debounced = useDebounce(query, 300);
  const term = debounced.trim();
  const tooShort = term.length < 2;

  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const current = debounced.trim();
    // No setState on this path: everything below is derived, so a short term
    // simply renders nothing rather than needing state to be cleared.
    if (current.length < 2) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    fetch(`${env.publicApiBaseUrl}/search?q=${encodeURIComponent(current)}&limit=5`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body) => {
        setResults({ term: current, data: body.data as SearchResults });
        setOpen(true);
        setActiveIndex(-1);
      })
      .catch((error) => {
        // An aborted request is expected, not a failure.
        if (error.name === 'AbortError') return;

        // A real failure must SAY so. Recording it and opening the panel is
        // what stops the box from spinning silently forever when the API is
        // unreachable — the user needs to know the search did not run, not
        // conclude there are no matches.
        setResults({ term: current, data: emptyResults, failed: true });
        setOpen(true);
      });

    return () => controller.abort();
  }, [debounced]);

  // Close the dropdown on an outside click.
  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Only ever render results that belong to the term currently in the box.
  const currentResults = !tooShort && results?.term === term ? results.data : null;
  // Derived, not stored: we are loading precisely when the debounced term is
  // searchable but no result for it has arrived yet.
  const loading = !tooShort && currentResults === null;

  const suggestions = currentResults
    ? [
        ...currentResults.destinations.map((d) => ({
          key: d._id,
          href: destinationHref(d),
          label: d.name,
          meta: `${d.city.name}, ${d.state.name}`,
          kind: d.category.name,
        })),
        ...currentResults.cities.map((c) => ({
          key: c._id,
          href: `/india/${c.state.slug}/${c.slug}`,
          label: c.name,
          meta: c.state.name,
          kind: 'City',
        })),
        ...currentResults.states.map((s) => ({
          key: s._id,
          href: `/india/${s.slug}`,
          label: s.name,
          meta: s.type === 'union-territory' ? 'Union Territory' : 'State',
          kind: 'Region',
        })),
      ].slice(0, 8)
    : [];

  function submit() {
    const typed = query.trim();
    if (typed.length > 0) {
      setOpen(false);
      router.push(`/search?q=${encodeURIComponent(typed)}`);
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      router.push(suggestions[activeIndex].href);
      setOpen(false);
    }
  }

  const failed = !tooShort && results?.term === term && results.failed === true;
  const showEmpty =
    open && !loading && !tooShort && currentResults !== null && suggestions.length === 0;

  /**
   * Whether the listbox element is actually in the DOM.
   *
   * `aria-controls` and `aria-activedescendant` must only be set when their
   * target exists — axe flags a dangling reference as a critical
   * `aria-valid-attr-value` failure, and a screen reader following the pointer
   * to a missing element is left with nothing.
   */
  const listboxVisible = open && !failed && !showEmpty && suggestions.length > 0;

  /**
   * Options below carry no nested link, deliberately.
   *
   * An anchor inside `role="option"` is a `nested-interactive` violation: the
   * option is already the interactive element as far as ARIA is concerned, and
   * a focusable descendant leaves screen readers announcing two overlapping
   * controls. The ARIA combobox pattern expects the option itself to be
   * activated, which is what happens here — by click, or by Enter through the
   * input's key handler.
   *
   * Losing middle-click-to-open is the cost, and a fair one: this dropdown is
   * a progressive enhancement, and the /search page it submits to renders the
   * same results as real, crawlable links.
   */

  return (
    <div ref={containerRef} className="relative w-full">
      {/* A real form, so Enter submits and the control works without JS. */}
      <form
        role="search"
        action="/search"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor="global-search" className="sr-only">
          Search destinations, cities and states
        </label>

        <div className="relative">
          <Search
            size={size === 'lg' ? 20 : 18}
            className="text-ink-400 pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            id="global-search"
            name="q"
            type="search"
            value={query}
            autoFocus={autoFocus}
            autoComplete="off"
            placeholder={placeholder}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => suggestions.length > 0 && setOpen(true)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded={listboxVisible}
            aria-controls={listboxVisible ? 'search-suggestions' : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              listboxVisible && activeIndex >= 0 ? `search-option-${activeIndex}` : undefined
            }
            className={cn(
              'border-line-strong text-ink-900 shadow-card placeholder:text-ink-400 w-full rounded-full border bg-white pr-11 pl-11',
              size === 'lg' ? 'h-14 text-base' : 'h-12 text-sm',
            )}
          />
          {loading && (
            <Loader2
              size={18}
              className="text-ink-400 absolute top-1/2 right-4 -translate-y-1/2 animate-spin"
              aria-hidden="true"
            />
          )}
        </div>
      </form>

      {/* Screen-reader status for the async result count. */}
      <p className="sr-only" role="status" aria-live="polite">
        {failed
          ? 'Search is temporarily unavailable'
          : loading
            ? 'Searching'
            : suggestions.length > 0
              ? `${suggestions.length} suggestions available`
              : ''}
      </p>

      {listboxVisible || showEmpty || (open && failed) ? (
        <div className="rounded-card border-line shadow-raised absolute top-full right-0 left-0 z-40 mt-2 overflow-hidden border bg-white">
          {failed ? (
            <p className="text-danger-600 px-4 py-6 text-center text-sm">
              Search is temporarily unavailable. Press Enter to open the full search page.
            </p>
          ) : showEmpty ? (
            <p className="text-ink-500 px-4 py-6 text-center text-sm">
              No matches for “{term}”. Try a destination, city or state name.
            </p>
          ) : (
            <ul id="search-suggestions" role="listbox" aria-label="Search suggestions">
              {suggestions.map((item, index) => (
                <li
                  key={item.key}
                  id={`search-option-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  onClick={() => {
                    setOpen(false);
                    router.push(item.href);
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={cn(
                    'border-line flex cursor-pointer items-baseline justify-between gap-3 border-b px-4 py-3 last:border-0',
                    index === activeIndex ? 'bg-sand-100' : 'hover:bg-sand-50',
                  )}
                >
                  <span className="min-w-0">
                    <span className="text-ink-900 block truncate text-sm font-medium">
                      {item.label}
                    </span>
                    <span className="text-ink-500 block truncate text-xs">{item.meta}</span>
                  </span>
                  <span className="text-ink-400 shrink-0 text-xs">{item.kind}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default SearchBar;
