import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';

import { Container, EmptyState, Section, Badge, ButtonLink } from '@/components/ui';
import { CardGrid, CityCard, DestinationCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import env from '@/lib/env';
import { openGraph } from '@/lib/seo';
import { ApiError } from '@/lib/api';
import { getState, getStates, isApiReachable } from '@/lib/queries';

export const revalidate = 900;

/**
 * Prerender every state at build time. There are only ~36, they change rarely,
 * and this makes the most-linked pages in the hierarchy instant.
 */
export async function generateStaticParams() {
  // Checked explicitly and uncached: the param list below can be served from
  // the build cache even when the API is down, and prerendering a page we
  // cannot then fetch fails the whole build. See isApiReachable().
  if (!(await isApiReachable())) return [];

  try {
    const { data } = await getStates({ limit: 60 });
    return data.map((state) => ({ state: state.slug }));
  } catch {
    // A build must not fail because the API was briefly unavailable; these
    // pages then render on demand instead.
    return [];
  }
}

export async function generateMetadata({ params }: PageProps<'/india/[state]'>): Promise<Metadata> {
  const { state: slug } = await params;

  try {
    const { data } = await getState(slug);
    const { state } = data;
    const title = `${state.name} — Tourist Destinations`;
    const description =
      state.shortDescription ??
      `Discover tourist destinations across ${state.name}, organised by city and category.`;

    return {
      title,
      description,
      alternates: { canonical: `/india/${state.slug}` },
      openGraph: openGraph({
        title,
        description,
        url: `/india/${state.slug}`,
        image: state.heroImage ? { url: state.heroImage.url, alt: state.heroImage.alt } : undefined,
      }),
    };
  } catch {
    return { title: 'State not found' };
  }
}

export default async function StatePage({ params }: PageProps<'/india/[state]'>) {
  const { state: slug } = await params;

  let payload;
  try {
    payload = (await getState(slug)).data;
  } catch (error) {
    // A missing state is a 404, not an error page. Anything else rethrows to
    // the error boundary so a real outage is not disguised as "not found".
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  const { state, cities, destinations } = payload;

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Place',
          name: state.name,
          description: state.shortDescription,
          url: `${env.siteUrl}/india/${state.slug}`,
          address: { '@type': 'PostalAddress', addressRegion: state.name, addressCountry: 'IN' },
        }}
      />

      <Container>
        <div className="pt-8">
          <Breadcrumbs
            items={[
              { label: 'Home', href: '/' },
              { label: 'Explore India', href: '/explore' },
              { label: state.name },
            ]}
            siteUrl={env.siteUrl}
          />
        </div>

        <header className="border-line border-b py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2">
            {state.type === 'union-territory' && <Badge tone="indigo">Union Territory</Badge>}
            <Badge>{regionLabel(state.region)}</Badge>
          </div>

          <h1 className="mt-4 text-4xl sm:text-5xl">{state.name}</h1>

          {state.shortDescription && (
            <p className="text-ink-500 mt-4 max-w-3xl text-lg">{state.shortDescription}</p>
          )}

          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4 text-sm">
            {state.capital && <Fact label="Capital" value={state.capital} />}
            <Fact label="Cities" value={String(state.cityCount)} />
            <Fact label="Destinations" value={String(state.destinationCount)} />
            {state.bestTimeToVisit && (
              <Fact label="Best time to visit" value={state.bestTimeToVisit} />
            )}
            {state.languages && state.languages.length > 0 && (
              <Fact label="Languages" value={state.languages.join(', ')} />
            )}
          </dl>
        </header>

        {state.description && (
          <Section title="Overview" className="border-line border-b">
            <div className="prose-tb">
              {state.description
                .split('\n')
                .filter(Boolean)
                .map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
            </div>
          </Section>
        )}

        <Section
          title="Cities"
          description={`Browse ${state.name} city by city.`}
          className="border-line border-b"
        >
          {cities.length === 0 ? (
            <EmptyState
              title="No cities listed yet"
              description="This state has no published cities."
            />
          ) : (
            <CardGrid columns={4}>
              {cities.map((city) => (
                <CityCard key={city._id} city={city} />
              ))}
            </CardGrid>
          )}
        </Section>

        <Section
          title="Destinations"
          description={`Notable places to visit across ${state.name}.`}
          action={
            state.destinationCount > destinations.length ? (
              <Link
                href={`/search?state=${state.slug}`}
                className="text-clay-700 hover:text-clay-800 text-sm font-medium"
              >
                See all {state.destinationCount} →
              </Link>
            ) : undefined
          }
        >
          {destinations.length === 0 ? (
            <EmptyState
              title="No destinations published yet"
              description={`We have not published destinations for ${state.name} yet.`}
              action={<ButtonLink href="/explore">Explore other states</ButtonLink>}
            />
          ) : (
            <CardGrid>
              {destinations.map((destination, index) => (
                <DestinationCard
                  key={destination._id}
                  destination={destination}
                  priority={index < 2}
                  showLocation={false}
                />
              ))}
            </CardGrid>
          )}
        </Section>
      </Container>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-ink-900 mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

function regionLabel(region: string): string {
  const labels: Record<string, string> = {
    north: 'North India',
    south: 'South India',
    east: 'East India',
    west: 'West India',
    northeast: 'North-East India',
    central: 'Central India',
  };
  return labels[region] ?? region;
}
