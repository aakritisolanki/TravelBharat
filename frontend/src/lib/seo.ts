/**
 * Shared SEO helpers.
 *
 * WHY THIS EXISTS
 * Next applies the file-based `opengraph-image` automatically — but only to
 * routes that do not declare their own `openGraph` metadata. A page that sets
 * `openGraph: { title, description, url }` silently loses the inherited image
 * and ships an imageless share card. Verified: `/explore` and `/india/[state]`
 * had no `og:image` for exactly that reason while `/categories`, which sets no
 * `openGraph` block, did.
 *
 * So any route that customises Open Graph must pass an image explicitly. This
 * is the fallback to use when the content has no photograph of its own.
 */
export const DEFAULT_OG_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'TravelBharat — Explore India, One Destination at a Time',
} as const;

/**
 * Builds an Open Graph block, falling back to the branded default card when
 * the page has no image of its own.
 */
export function openGraph({
  title,
  description,
  url,
  image,
}: {
  title: string;
  description: string;
  url: string;
  image?: { url: string; alt: string };
}) {
  return {
    title: `${title} | TravelBharat`,
    description,
    url,
    images: image ? [{ url: image.url, alt: image.alt }] : [DEFAULT_OG_IMAGE],
  };
}
