import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

import { Container, EmptyState, Pagination, CardGridSkeleton, Badge } from '@/components/ui';
import { CardGrid, DestinationCard, StateCard, CityCard } from '@/components/cards';
import { SearchBar } from '@/components/search/SearchBar';
import { FilterBar } from '@/components/search/FilterBar';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import env from '@/lib/env';
import { getCategories, getCities, getDestinations, getStates, search } from '@/lib/queries';

/**
 * Search and browse.
 *
 * Server-rendered from `searchParams`, so results are shareable, bookmarkable
 * and crawlable, and the page works without JavaScript. The two client
 * components — the search box and the filter selects — are enhancements on top.
 *
 * Two modes share this route: a text query (`?q=`) runs full-text search, while
 * filters alone browse the destination catalogue. That keeps one URL for
 * "find me things" instead of splitting search and browse.
 */

export const metadata: Metadata = {
  title: 'Search Destinations',
  description:
    'Search tourist destinations across India by name, city, state or category, and filter the results.',
  alternates: { canonical: '/search' },
  // Query-string result pages should not compete with the canonical content
  // pages in the index.
  robots: { index: false, follow: true },
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const params = await searchParams;

  const q = first(params.q)?.trim() ?? '';
  const state = first(params.state) ?? '';
  const city = first(params.city) ?? '';
  const category = first(params.category) ?? '';
  const sort = first(params.sort) ?? '';
  const page = Math.max(1, Number.parseInt(first(params.page) ?? '1', 10) || 1);

  return (
    <Container>
      <div className="pt-8">
        <Breadcrumbs
          items={[{ label: 'Home', href: '/' }, { label: 'Search' }]}
          siteUrl={env.siteUrl}
        />
      </div>

      <header className="py-8 sm:py-10">
        <h1 className="text-3xl sm:text-4xl">
          {q ? <>Results for “{q}”</> : 'Search destinations'}
        </h1>
        <div className="mt-6 max-w-2xl">
          <SearchBar initialQuery={q} autoFocus={!q} />
        </div>
      </header>

      {/* Filters are fetched independently of results so the controls render
          even if the result query is slow or fails. */}
      <Suspense fallback={<div className="rounded-card border-line h-24 border bg-white" />}>
        <Filters />
      </Suspense>

      <Suspense
        key={`${q}|${state}|${city}|${category}|${sort}|${page}`}
        fallback={<ResultsSkeleton />}
      >
        <Results q={q} state={state} city={city} category={category} sort={sort} page={page} />
      </Suspense>
    </Container>
  );
}

async function Filters() {
  const [statesResult, citiesResult, categoriesResult] = await Promise.allSettled([
    getStates({ limit: 60 }),
    getCities({ limit: 60 }),
    getCategories(),
  ]);

  return (
    <FilterBar
      states={statesResult.status === 'fulfilled' ? statesResult.value.data : []}
      cities={citiesResult.status === 'fulfilled' ? citiesResult.value.data : []}
      categories={categoriesResult.status === 'fulfilled' ? categoriesResult.value.data : []}
    />
  );
}

function ResultsSkeleton() {
  return (
    <div className="py-10">
      <CardGridSkeleton count={8} />
    </div>
  );
}

async function Results({
  q,
  state,
  city,
  category,
  sort,
  page,
}: {
  q: string;
  state: string;
  city: string;
  category: string;
  sort: string;
  page: number;
}) {
  const buildHref = (target: number) => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (state) next.set('state', state);
    if (city) next.set('city', city);
    if (category) next.set('category', category);
    if (sort) next.set('sort', sort);
    if (target > 1) next.set('page', String(target));
    const query = next.toString();
    return query ? `/search?${query}` : '/search';
  };

  // Text query -> full-text search. Filters only -> browse the catalogue.
  if (q) {
    let results;
    let meta;
    try {
      const response = await search({ q, page, limit: 12 });
      results = response.data;
      meta = response.meta;
    } catch {
      return (
        <div className="py-10">
          <EmptyState
            title="Search is unavailable"
            description="We could not reach the search service. Please try again in a moment."
          />
        </div>
      );
    }

    const totalShown = results.destinations.length + results.cities.length + results.states.length;

    if (totalShown === 0) {
      return (
        <div className="py-10">
          <EmptyState
            title={`No results for “${q}”`}
            description="Check the spelling, or try a broader term such as a state or category name."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {['Rajasthan', 'Heritage', 'Kerala'].map((term) => (
                  <Link key={term} href={`/search?q=${encodeURIComponent(term)}`}>
                    <Badge className="hover:bg-sand-200">{term}</Badge>
                  </Link>
                ))}
              </div>
            }
          />
        </div>
      );
    }

    return (
      <div className="space-y-14 py-10">
        {results.states.length > 0 && (
          <section aria-labelledby="r-states">
            <h2 id="r-states" className="mb-5 text-xl">
              States &amp; Union Territories
            </h2>
            <CardGrid columns={3}>
              {results.states.map((item) => (
                <StateCard key={item._id} state={item} />
              ))}
            </CardGrid>
          </section>
        )}

        {results.cities.length > 0 && (
          <section aria-labelledby="r-cities">
            <h2 id="r-cities" className="mb-5 text-xl">
              Cities
            </h2>
            <CardGrid columns={4}>
              {results.cities.map((item) => (
                <CityCard key={item._id} city={item} />
              ))}
            </CardGrid>
          </section>
        )}

        {results.destinations.length > 0 && (
          <section aria-labelledby="r-destinations">
            <h2 id="r-destinations" className="mb-5 text-xl">
              Destinations
              <span className="text-ink-500 ml-2 text-base font-normal">
                {meta?.total ?? results.destinations.length}
              </span>
            </h2>
            <CardGrid>
              {results.destinations.map((item, index) => (
                <DestinationCard key={item._id} destination={item} priority={index < 2} />
              ))}
            </CardGrid>
            <Pagination
              page={meta?.page ?? 1}
              totalPages={meta?.totalPages ?? 1}
              buildHref={buildHref}
            />
          </section>
        )}
      </div>
    );
  }

  // Browse mode.
  let destinations;
  let meta;
  try {
    const response = await getDestinations({
      state: state || undefined,
      city: city || undefined,
      category: category || undefined,
      sort: (sort || undefined) as 'name' | 'name-desc' | 'popular' | 'newest' | undefined,
      page,
      limit: 12,
    });
    destinations = response.data;
    meta = response.meta;
  } catch {
    return (
      <div className="py-10">
        <EmptyState
          title="Destinations are unavailable"
          description="We could not reach the catalogue. Please try again in a moment."
        />
      </div>
    );
  }

  if (destinations.length === 0) {
    return (
      <div className="py-10">
        <EmptyState
          title="No destinations match those filters"
          description="Try removing a filter, or search by name instead."
          action={
            <Link href="/search" className="text-clay-700 text-sm font-medium hover:underline">
              Clear all filters
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="py-10">
      <p className="text-ink-500 mb-5 text-sm">
        {meta?.total ?? destinations.length} destination
        {(meta?.total ?? destinations.length) === 1 ? '' : 's'}
        {state && <> in {state.replace(/-/g, ' ')}</>}
      </p>

      <CardGrid>
        {destinations.map((destination, index) => (
          <DestinationCard key={destination._id} destination={destination} priority={index < 2} />
        ))}
      </CardGrid>

      <Pagination page={meta?.page ?? 1} totalPages={meta?.totalPages ?? 1} buildHref={buildHref} />
    </div>
  );
}
