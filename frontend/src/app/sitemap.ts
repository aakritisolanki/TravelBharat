import type { MetadataRoute } from 'next';
import env from '@/lib/env';
import { getCategories, getDestinations, getStates } from '@/lib/queries';
import { destinationHref } from '@/types/api';

/**
 * Sitemap (PRD §22).
 *
 * Built from the API rather than hardcoded, so newly published destinations
 * appear without a code change. Revalidated hourly so it is regenerated on a
 * schedule rather than on every crawler request.
 */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = env.siteUrl;

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: base, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/explore`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/categories`, changeFrequency: 'monthly', priority: 0.7 },
  ];

  // A failure here must not produce a 500 for a crawler; degrade to the
  // static routes instead.
  const [statesResult, categoriesResult, destinationsResult] = await Promise.allSettled([
    getStates({ limit: 60 }),
    getCategories(),
    // The API caps limit at 60, so page through to cover the full catalogue.
    collectAllDestinations(),
  ]);

  const states = statesResult.status === 'fulfilled' ? statesResult.value.data : [];
  const categories = categoriesResult.status === 'fulfilled' ? categoriesResult.value.data : [];
  const destinations = destinationsResult.status === 'fulfilled' ? destinationsResult.value : [];

  // Cities are derived from destinations, so only cities with published
  // content are listed — an empty city page is not worth indexing.
  const cityUrls = new Map<string, string>();
  for (const destination of destinations) {
    const path = `/india/${destination.state.slug}/${destination.city.slug}`;
    cityUrls.set(path, path);
  }

  return [
    ...staticRoutes,
    ...states.map((state) => ({
      url: `${base}/india/${state.slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...categories.map((category) => ({
      url: `${base}/categories/${category.slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    })),
    ...[...cityUrls.values()].map((path) => ({
      url: `${base}${path}`,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...destinations.map((destination) => ({
      url: `${base}${destinationHref(destination)}`,
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    })),
  ];
}

/** Pages through the destination list until every published record is collected. */
async function collectAllDestinations() {
  const all = [];
  let page = 1;
  let totalPages = 1;

  // Bounded so a bad `meta` response cannot loop forever.
  while (page <= totalPages && page <= 50) {
    const response = await getDestinations({ page, limit: 60 });
    all.push(...response.data);
    totalPages = response.meta?.totalPages ?? 1;
    page += 1;
  }

  return all;
}
