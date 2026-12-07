import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clock, IndianRupee, MapPin, CalendarDays, Tag, ShieldCheck, Info } from 'lucide-react';

import { Container, Section, Badge, EmptyState } from '@/components/ui';
import { CardGrid, DestinationCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import { Gallery } from '@/components/destination/Gallery';
import { MapSection } from '@/components/destination/MapSection';
import env from '@/lib/env';
import { ApiError } from '@/lib/api';
import { getDestination, getDestinations, getNearby } from '@/lib/queries';
import { destinationHref, type DestinationDetail } from '@/types/api';

export const revalidate = 900;

type Props = PageProps<'/india/[state]/[city]/[destination]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { state, city, destination: slug } = await params;

  try {
    const { data } = await getDestination(state, city, slug);
    const title = `${data.name}, ${data.city.name}`;
    const image = data.images?.[0];

    return {
      title,
      description: data.shortDescription,
      alternates: { canonical: destinationHref(data) },
      openGraph: {
        type: 'article',
        title: `${title} | TravelBharat`,
        description: data.shortDescription,
        url: destinationHref(data),
        images: image ? [{ url: image.url, alt: image.alt, width: 1200, height: 630 }] : undefined,
      },
      twitter: {
        card: 'summary_large_image',
        title: `${title} | TravelBharat`,
        description: data.shortDescription,
        images: image ? [image.url] : undefined,
      },
    };
  } catch {
    return { title: 'Destination not found' };
  }
}

export default async function DestinationPage({ params }: Props) {
  const { state: stateSlug, city: citySlug, destination: slug } = await params;

  let destination: DestinationDetail;
  try {
    destination = (await getDestination(stateSlug, citySlug, slug)).data;
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  // Curated nearby links come with the detail payload. Only call the fallback
  // endpoint when there are none, rather than on every page view.
  const curated = destination.nearbyAttractions ?? [];
  const [nearbyResult, moreResult] = await Promise.allSettled([
    curated.length > 0 ? Promise.resolve(null) : getNearby(destination._id, 4),
    getDestinations({ category: destination.category.slug, limit: 5 }),
  ]);

  const nearby =
    curated.length > 0
      ? curated
      : nearbyResult.status === 'fulfilled' && nearbyResult.value
        ? nearbyResult.value.data
        : [];

  const nearbyStrategy =
    curated.length > 0
      ? 'curated'
      : nearbyResult.status === 'fulfilled' && nearbyResult.value
        ? nearbyResult.value.meta?.strategy
        : undefined;

  const sameCategory =
    moreResult.status === 'fulfilled'
      ? moreResult.value.data.filter((d) => d._id !== destination._id).slice(0, 4)
      : [];

  const hero = destination.images?.[0];
  const coords = destination.coordinates?.coordinates;
  const gallery = destination.images ?? [];

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'TouristAttraction',
          name: destination.name,
          description: destination.shortDescription,
          url: `${env.siteUrl}${destinationHref(destination)}`,
          image: destination.images?.map((image) => image.url),
          address: {
            '@type': 'PostalAddress',
            addressLocality: destination.city.name,
            addressRegion: destination.state.name,
            addressCountry: 'IN',
          },
          ...(coords
            ? { geo: { '@type': 'GeoCoordinates', latitude: coords[1], longitude: coords[0] } }
            : {}),
          isAccessibleForFree: undefined,
          touristType: destination.category.name,
        }}
      />

      {/* ------------------------------------------------------------ Hero */}
      <section className="border-line relative isolate border-b">
        <div className="absolute inset-0 -z-10">
          {hero ? (
            <Image src={hero.url} alt="" fill priority sizes="100vw" className="object-cover" />
          ) : (
            <div className="bg-sand-200 h-full w-full" />
          )}
          <div className="photo-scrim absolute inset-0" />
        </div>

        <Container className="py-12 sm:py-20">
          <div className="[&_*]:text-white/85">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: destination.state.name, href: `/india/${destination.state.slug}` },
                {
                  label: destination.city.name,
                  href: `/india/${destination.state.slug}/${destination.city.slug}`,
                },
                { label: destination.name },
              ]}
              siteUrl={env.siteUrl}
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Badge tone="clay" className="bg-clay-600 border-transparent text-white">
              {destination.category.name}
            </Badge>
            {destination.verified ? (
              <Badge tone="success" className="bg-success-600 border-transparent text-white">
                <ShieldCheck size={12} className="mr-1" aria-hidden="true" />
                Verified
              </Badge>
            ) : (
              <Badge className="border-white/25 bg-white/10 text-white/85">Awaiting review</Badge>
            )}
          </div>

          <h1 className="font-display mt-4 max-w-4xl text-4xl leading-tight text-white sm:text-5xl lg:text-6xl">
            {destination.name}
          </h1>

          <p className="mt-3 text-lg text-white/90">
            <Link
              href={`/india/${destination.state.slug}/${destination.city.slug}`}
              className="underline decoration-white/30 underline-offset-4 hover:text-white"
            >
              {destination.city.name}
            </Link>
            {', '}
            <Link
              href={`/india/${destination.state.slug}`}
              className="underline decoration-white/30 underline-offset-4 hover:text-white"
            >
              {destination.state.name}
            </Link>
          </p>

          <p className="mt-5 max-w-3xl text-lg text-white/90">{destination.shortDescription}</p>
        </Container>

        {hero?.credit && (
          <p className="photo-credit absolute right-3 bottom-2 max-w-[70%] truncate rounded px-1.5 py-0.5 text-[11px]">
            {hero.credit}
          </p>
        )}
      </section>

      <Container>
        <div className="grid grid-cols-1 gap-10 py-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-14">
          {/* --------------------------------------------------------- Main */}
          <div className="min-w-0">
            <section aria-labelledby="overview">
              <h2 id="overview" className="text-2xl">
                Overview
              </h2>
              <div className="prose-tb mt-4">
                {destination.description
                  .split('\n')
                  .filter(Boolean)
                  .map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
              </div>
            </section>

            {destination.historicalSignificance && (
              <section aria-labelledby="history" className="mt-12">
                <h2 id="history" className="text-2xl">
                  Historical significance
                </h2>
                <div className="prose-tb mt-4">
                  {destination.historicalSignificance
                    .split('\n')
                    .filter(Boolean)
                    .map((para, i) => (
                      <p key={i}>{para}</p>
                    ))}
                </div>
              </section>
            )}

            {destination.bestTimeToVisit?.months?.length ? (
              <section aria-labelledby="best-time" className="mt-12">
                <h2 id="best-time" className="text-2xl">
                  Best time to visit
                </h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {destination.bestTimeToVisit.months.map((month) => (
                    <li key={month}>
                      <Badge tone="indigo">{month}</Badge>
                    </li>
                  ))}
                </ul>
                {destination.bestTimeToVisit.note && (
                  <p className="text-ink-500 mt-4">{destination.bestTimeToVisit.note}</p>
                )}
              </section>
            ) : null}

            {gallery.length > 1 && (
              <section aria-labelledby="gallery" className="mt-12">
                <h2 id="gallery" className="text-2xl">
                  Gallery
                </h2>
                <p className="text-ink-500 mt-2 text-sm">
                  {gallery.length} photographs. Select any image to view it larger.
                </p>
                <div className="mt-4">
                  <Gallery images={gallery} destinationName={destination.name} />
                </div>
              </section>
            )}

            {coords && (
              <section aria-labelledby="map" className="mt-12">
                <h2 id="map" className="text-2xl">
                  Location
                </h2>
                {destination.location && (
                  <p className="text-ink-500 mt-2">{destination.location}</p>
                )}
                <div className="mt-4">
                  <MapSection
                    latitude={coords[1]}
                    longitude={coords[0]}
                    name={destination.name}
                    location={destination.location}
                  />
                </div>
              </section>
            )}

            {destination.sources && destination.sources.length > 0 && (
              <section aria-labelledby="sources" className="border-line mt-12 border-t pt-8">
                <h2 id="sources" className="text-ink-900 font-sans text-sm font-semibold">
                  Sources
                </h2>
                <ul className="text-ink-500 mt-3 space-y-1.5 text-sm">
                  {destination.sources.map((source) => (
                    <li key={source.label}>
                      {source.url ? (
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-clay-700 underline"
                        >
                          {source.label}
                        </a>
                      ) : (
                        source.label
                      )}
                    </li>
                  ))}
                </ul>
                {!destination.verified && (
                  <p className="bg-sand-100 text-ink-500 mt-4 flex items-start gap-2 rounded-md p-3 text-xs">
                    <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      This entry has not yet been checked by an editor. Confirm timings, fees and
                      access with the site operator before travelling.
                    </span>
                  </p>
                )}
              </section>
            )}
          </div>

          {/* ------------------------------------------------------ Sidebar */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-card border-line shadow-card border bg-white p-5">
              <h2 className="text-ink-500 font-sans text-sm font-semibold tracking-wide uppercase">
                Quick information
              </h2>

              <dl className="mt-4 space-y-4 text-sm">
                <QuickFact icon={<Tag size={16} />} label="Category">
                  <Link
                    href={`/categories/${destination.category.slug}`}
                    className="text-clay-700 hover:underline"
                  >
                    {destination.category.name}
                  </Link>
                </QuickFact>

                <QuickFact icon={<MapPin size={16} />} label="Location">
                  {destination.location ?? `${destination.city.name}, ${destination.state.name}`}
                </QuickFact>

                <QuickFact icon={<Clock size={16} />} label="Timings">
                  {destination.timings?.open && destination.timings?.close ? (
                    <>
                      {destination.timings.open} – {destination.timings.close}
                    </>
                  ) : (
                    <span className="text-ink-500">Not recorded</span>
                  )}
                  {destination.timings?.closedOn && destination.timings.closedOn.length > 0 && (
                    <span className="text-danger-600 mt-1 block">
                      Closed {destination.timings.closedOn.join(', ')}
                    </span>
                  )}
                  {destination.timings?.note && (
                    <span className="text-ink-500 mt-1 block text-xs">
                      {destination.timings.note}
                    </span>
                  )}
                </QuickFact>

                <QuickFact icon={<IndianRupee size={16} />} label="Entry fee">
                  {destination.entryFee?.indian ? (
                    <>
                      {destination.entryFee.indian}
                      {destination.entryFee.foreign && (
                        <span className="text-ink-500 mt-1 block">
                          Visitors from abroad: {destination.entryFee.foreign}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-ink-500">Not recorded</span>
                  )}
                  {destination.entryFee?.note && (
                    <span className="text-ink-500 mt-1 block text-xs">
                      {destination.entryFee.note}
                    </span>
                  )}
                </QuickFact>

                {destination.bestTimeToVisit?.months?.length ? (
                  <QuickFact icon={<CalendarDays size={16} />} label="Best months">
                    {destination.bestTimeToVisit.months.join(', ')}
                  </QuickFact>
                ) : null}

                {coords && (
                  <QuickFact icon={<MapPin size={16} />} label="Coordinates">
                    <span className="tabular-nums">
                      {coords[1].toFixed(4)}°N, {coords[0].toFixed(4)}°E
                    </span>
                  </QuickFact>
                )}
              </dl>
            </div>

            {destination.tags && destination.tags.length > 0 && (
              <div className="mt-6">
                <h2 className="text-ink-500 font-sans text-sm font-semibold tracking-wide uppercase">
                  Tags
                </h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {destination.tags.map((tag) => (
                    <li key={tag}>
                      <Link href={`/search?q=${encodeURIComponent(tag)}`}>
                        <Badge className="hover:bg-sand-200">{tag}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>

        {/* ------------------------------------------------------- Nearby */}
        <Section
          title="Nearby attractions"
          description={nearbyDescription(nearbyStrategy, destination.city.name)}
          className="border-line border-t"
        >
          {nearby.length === 0 ? (
            <EmptyState
              title="Nothing else listed nearby yet"
              description={`We have not published other destinations near ${destination.name}.`}
            />
          ) : (
            <CardGrid>
              {nearby.map((item) => (
                <DestinationCard key={item._id} destination={item} />
              ))}
            </CardGrid>
          )}
        </Section>

        {/* -------------------------------------------------- Explore more */}
        {sameCategory.length > 0 && (
          <Section
            title={`More ${destination.category.name.toLowerCase()} destinations`}
            description="Similar places elsewhere in India."
            className="border-line border-t"
          >
            <CardGrid>
              {sameCategory.map((item) => (
                <DestinationCard key={item._id} destination={item} />
              ))}
            </CardGrid>
          </Section>
        )}
      </Container>
    </>
  );
}

/**
 * The API reports which strategy produced the nearby list, so the heading can
 * be honest about it rather than implying a proximity it did not compute
 * (ARCHITECTURE.md R-8).
 */
function nearbyDescription(strategy: string | undefined, cityName: string): string {
  if (strategy === 'geo') return 'Other destinations within roughly 25 km.';
  if (strategy === 'same-city') return `Other places to visit in ${cityName}.`;
  return 'Places worth combining with this visit.';
}

/**
 * One row of the quick-information list.
 *
 * The wrapping <div> contains ONLY <dt> and <dd>. An earlier version nested
 * them two divs deep alongside a sibling <span> for the icon, which is invalid
 * inside a <dl> — axe flagged it as both `definition-list` and `dlitem`, and
 * assistive technology would not have paired the terms with their values. The
 * icon now lives inside the <dt> where it belongs.
 */
function QuickFact({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-ink-500 flex items-center gap-2 text-xs tracking-wide uppercase">
        <span className="text-clay-600 shrink-0" aria-hidden="true">
          {icon}
        </span>
        {label}
      </dt>
      <dd className="text-ink-900 mt-1 pl-6">{children}</dd>
    </div>
  );
}
