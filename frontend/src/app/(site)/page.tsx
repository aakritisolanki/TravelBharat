import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { Container, Section, ButtonLink, EmptyState } from '@/components/ui';
import { CardGrid, DestinationCard, StateCard, CategoryCard } from '@/components/cards';
import { SearchBar } from '@/components/search/SearchBar';
import { JsonLd } from '@/components/JsonLd';
import env from '@/lib/env';
import { getCategories, getDestinations, getStates, getStats } from '@/lib/queries';
import type { DestinationCard as DestinationCardType } from '@/types/api';

/**
 * Homepage.
 *
 * A server component throughout, so the only JavaScript shipped is the search
 * box. Every section is data-driven; nothing about destinations or categories
 * is hardcoded here (Rule 4, PRD §13).
 *
 * Section order follows PRD §8 but deliberately does not include all eleven
 * blocks at full weight — §8 also says not to overcrowd the page.
 */

export const revalidate = 3600;

/**
 * The homepage is reachable as `/`, `/?utm_source=…` and so on, so it needs a
 * canonical like every other route — it was the one page missing one.
 */
export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

export default async function HomePage() {
  // One parallel round trip rather than a waterfall. Each is independently
  // recoverable so a single failing section cannot blank the homepage.
  const [
    statsResult,
    featuredResult,
    popularResult,
    lesserKnownResult,
    statesResult,
    categoriesResult,
  ] = await Promise.allSettled([
    getStats(),
    getDestinations({ featured: true, limit: 8 }),
    getDestinations({ sort: 'popular', limit: 4 }),
    getDestinations({ lesserKnown: true, limit: 4 }),
    getStates({ featured: true, limit: 6 }),
    getCategories(),
  ]);

  const stats = statsResult.status === 'fulfilled' ? statsResult.value.data : null;
  const featured = featuredResult.status === 'fulfilled' ? featuredResult.value.data : [];
  const popular = popularResult.status === 'fulfilled' ? popularResult.value.data : [];
  const lesserKnown = lesserKnownResult.status === 'fulfilled' ? lesserKnownResult.value.data : [];
  const states = statesResult.status === 'fulfilled' ? statesResult.value.data : [];
  const categories = categoriesResult.status === 'fulfilled' ? categoriesResult.value.data : [];

  // The hero image is the first featured destination's photograph, so the
  // homepage always leads with something real rather than a stock backdrop.
  const heroImage = featured[0]?.images?.[0];

  const everythingFailed = !stats && featured.length === 0 && states.length === 0;

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'TravelBharat',
          url: env.siteUrl,
          description:
            'State-wise and city-wise information about tourist destinations across India.',
          potentialAction: {
            '@type': 'SearchAction',
            target: `${env.siteUrl}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        }}
      />

      {/* ------------------------------------------------------------ Hero */}
      <section className="border-line relative isolate overflow-hidden border-b">
        <div className="absolute inset-0 -z-10">
          {heroImage ? (
            <Image
              src={heroImage.url}
              alt=""
              fill
              // The single largest paint on the page — never lazy-loaded.
              priority
              sizes="100vw"
              className="object-cover"
            />
          ) : (
            <div className="bg-sand-200 h-full w-full" />
          )}
          {/* Flat scrim rather than a gradient (PRD §24), at the opacity that
              keeps white text above AA even over a pure-white photograph. */}
          <div className="photo-scrim absolute inset-0" />
        </div>

        <Container className="py-24 sm:py-32">
          <div className="max-w-3xl">
            <p className="text-clay-200 text-sm font-medium tracking-[0.2em] uppercase">
              India · {stats?.states ?? '—'} states · {stats?.unionTerritories ?? '—'} union
              territories
            </p>

            <h1 className="font-display mt-4 text-4xl leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl">
              Explore India, one destination at a time.
            </h1>

            <p className="mt-5 max-w-2xl text-lg text-white/90">
              A structured guide to {stats?.destinations ?? 'hundreds of'} tourist destinations
              across {stats?.cities ?? 'dozens of'} cities — heritage, nature, faith and adventure,
              organised so you can actually find things.
            </p>

            <div className="mt-8 max-w-2xl">
              <SearchBar size="lg" placeholder="Try “Jaipur”, “Kerala”, or “Amer Fort”…" />
            </div>

            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/85">
              <span>Popular:</span>
              {['Rajasthan', 'Taj Mahal', 'Kerala', 'Ladakh'].map((term) => (
                <Link
                  key={term}
                  href={`/search?q=${encodeURIComponent(term)}`}
                  className="underline decoration-white/40 underline-offset-4 hover:text-white"
                >
                  {term}
                </Link>
              ))}
            </p>
          </div>
        </Container>

        {heroImage?.credit && (
          <p className="photo-credit absolute right-3 bottom-2 max-w-[70%] truncate rounded px-1.5 py-0.5 text-[11px]">
            {heroImage.credit}
          </p>
        )}
      </section>

      <Container>
        {everythingFailed ? (
          <div className="py-20">
            <EmptyState
              title="We can’t load destinations right now"
              description="The catalogue is temporarily unavailable. Please try again in a moment."
              action={<ButtonLink href="/">Retry</ButtonLink>}
            />
          </div>
        ) : (
          <>
            {/* ------------------------------------------ Popular destinations */}
            {popular.length > 0 && (
              <Section
                title="Popular destinations"
                description="The places travellers look up most often."
                action={<MoreLink href="/search">Browse all</MoreLink>}
              >
                <CardGrid>
                  {popular.map((destination, index) => (
                    <DestinationCard
                      key={destination._id}
                      destination={destination}
                      priority={index < 2}
                    />
                  ))}
                </CardGrid>
              </Section>
            )}

            <div className="rule-jaali" />

            {/* --------------------------------------------- Explore by category */}
            {categories.length > 0 && (
              <Section
                title="Explore by category"
                description="Every destination is classified, so you can browse by the kind of place rather than the map."
              >
                <CardGrid columns={4}>
                  {categories.map((category) => (
                    <CategoryCard key={category._id} category={category} />
                  ))}
                </CardGrid>
              </Section>
            )}

            <div className="rule-jaali" />

            {/* ---------------------------------------------------- Explore India */}
            {states.length > 0 && (
              <Section
                title="Featured states"
                description="Start with a region and work down to cities and destinations."
                action={<MoreLink href="/explore">All states &amp; UTs</MoreLink>}
              >
                <CardGrid columns={3}>
                  {states.map((state) => (
                    <StateCard key={state._id} state={state} />
                  ))}
                </CardGrid>
              </Section>
            )}

            <div className="rule-jaali" />

            {/* ----------------------------------------------------- Heritage etc. */}
            {featured.length > 4 && (
              <Section
                title="Worth the journey"
                description="Sites that reward the detour, from World Heritage monuments to high mountain passes."
              >
                <CardGrid>
                  {featured.slice(0, 8).map((destination) => (
                    <DestinationCard key={destination._id} destination={destination} />
                  ))}
                </CardGrid>
              </Section>
            )}

            {/* --------------------------------------------------- Lesser known */}
            {lesserKnown.length > 0 && (
              <Section
                title="Lesser-known destinations"
                description="Places that rarely make the standard itinerary."
              >
                <CardGrid>
                  {lesserKnown.map((destination: DestinationCardType) => (
                    <DestinationCard key={destination._id} destination={destination} />
                  ))}
                </CardGrid>
              </Section>
            )}
          </>
        )}
      </Container>

      {/* ------------------------------------------------------------- CTA */}
      <section className="border-line border-t bg-indigo-800">
        <Container className="py-16 text-center sm:py-20">
          <h2 className="font-display text-3xl text-white sm:text-4xl">
            Start with a state. End up somewhere unexpected.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-white/90">
            Browse India state by state, narrow down to a city, and find what is actually worth
            seeing there.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/explore" className="hover:bg-sand-100 bg-white text-indigo-800">
              Explore India
            </ButtonLink>
            <ButtonLink
              href="/categories"
              variant="secondary"
              className="border-white/30 bg-transparent text-white hover:bg-white/10"
            >
              Browse categories
            </ButtonLink>
          </div>
        </Container>
      </section>
    </>
  );
}

function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-clay-700 hover:text-clay-800 inline-flex items-center gap-1.5 text-sm font-medium"
    >
      {children}
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}
