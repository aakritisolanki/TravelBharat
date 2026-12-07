import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Container, EmptyState, Section, ButtonLink } from '@/components/ui';
import { CardGrid, DestinationCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import { MapSection } from '@/components/destination/MapSection';
import env from '@/lib/env';
import { openGraph } from '@/lib/seo';
import { ApiError } from '@/lib/api';
import { getCity } from '@/lib/queries';

export const revalidate = 900;

export async function generateMetadata({
  params,
}: PageProps<'/india/[state]/[city]'>): Promise<Metadata> {
  const { state, city: citySlug } = await params;

  try {
    const { data } = await getCity(state, citySlug);
    const title = `${data.city.name}, ${data.city.state.name} — Places to Visit`;
    const description =
      data.city.shortDescription ??
      `Tourist destinations in ${data.city.name}, ${data.city.state.name}.`;

    return {
      title,
      description,
      alternates: { canonical: `/india/${state}/${citySlug}` },
      openGraph: openGraph({
        title,
        description,
        url: `/india/${state}/${citySlug}`,
        image: data.city.heroImage
          ? { url: data.city.heroImage.url, alt: data.city.heroImage.alt }
          : undefined,
      }),
    };
  } catch {
    return { title: 'City not found' };
  }
}

export default async function CityPage({ params }: PageProps<'/india/[state]/[city]'>) {
  const { state: stateSlug, city: citySlug } = await params;

  let payload;
  try {
    payload = (await getCity(stateSlug, citySlug)).data;
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  const { city, destinations } = payload;

  // Stored as GeoJSON [lng, lat]; the map takes (lat, lng).
  const coords = city.coordinates?.coordinates;

  // Group by category so a city page reads as a guide rather than a flat dump.
  const byCategory = new Map<string, typeof destinations>();
  for (const destination of destinations) {
    const key = destination.category.name;
    byCategory.set(key, [...(byCategory.get(key) ?? []), destination]);
  }

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'City',
          name: city.name,
          description: city.shortDescription,
          url: `${env.siteUrl}/india/${city.state.slug}/${city.slug}`,
          containedInPlace: { '@type': 'Place', name: city.state.name },
          ...(coords
            ? {
                geo: {
                  '@type': 'GeoCoordinates',
                  latitude: coords[1],
                  longitude: coords[0],
                },
              }
            : {}),
        }}
      />

      <Container>
        <div className="pt-8">
          <Breadcrumbs
            items={[
              { label: 'Home', href: '/' },
              { label: 'Explore India', href: '/explore' },
              { label: city.state.name, href: `/india/${city.state.slug}` },
              { label: city.name },
            ]}
            siteUrl={env.siteUrl}
          />
        </div>

        <header className="border-line border-b py-10 sm:py-14">
          <p className="text-clay-600 text-sm font-medium tracking-[0.15em] uppercase">
            {city.state.name}
          </p>
          <h1 className="mt-3 text-4xl sm:text-5xl">{city.name}</h1>
          {city.shortDescription && (
            <p className="text-ink-500 mt-4 max-w-3xl text-lg">{city.shortDescription}</p>
          )}
          <p className="text-ink-500 mt-6 text-sm">
            {city.destinationCount} destination{city.destinationCount === 1 ? '' : 's'} listed
          </p>
        </header>

        {city.description && (
          <Section title="About the city" className="border-line border-b">
            <div className="prose-tb">
              {city.description
                .split('\n')
                .filter(Boolean)
                .map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
            </div>
          </Section>
        )}

        {destinations.length === 0 ? (
          <Section title="Destinations">
            <EmptyState
              title="No destinations published yet"
              description={`We have not published destinations for ${city.name} yet.`}
              action={
                <ButtonLink href={`/india/${city.state.slug}`}>
                  Back to {city.state.name}
                </ButtonLink>
              }
            />
          </Section>
        ) : (
          [...byCategory.entries()].map(([categoryName, items], groupIndex) => (
            <Section
              key={categoryName}
              title={categoryName}
              description={`${items.length} ${categoryName.toLowerCase()} destination${items.length === 1 ? '' : 's'} in ${city.name}.`}
              className="border-line border-b"
            >
              <CardGrid>
                {items.map((destination, index) => (
                  <DestinationCard
                    key={destination._id}
                    destination={destination}
                    priority={groupIndex === 0 && index < 2}
                    showLocation={false}
                  />
                ))}
              </CardGrid>
            </Section>
          ))
        )}

        {coords && (
          <Section title="Location" description={`Where ${city.name} sits on the map.`}>
            <MapSection
              latitude={coords[1]}
              longitude={coords[0]}
              name={city.name}
              location={`${city.name}, ${city.state.name}`}
            />
          </Section>
        )}
      </Container>
    </>
  );
}
