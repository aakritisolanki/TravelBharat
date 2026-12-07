/**
 * Wikimedia Commons URL handling, shared by enrichment and licence resolution.
 *
 * The same photograph reaches us in three different URL shapes: Wikidata's P18
 * gives `Special:FilePath/Foo.jpg`, the Wikipedia article API gives a direct
 * `upload.wikimedia.org` path with tracking parameters attached, and thumbnail
 * URLs bury the real filename one segment from the end. Comparing those strings
 * directly says they are three different images when they are one, which is how
 * every enriched record ended up with its hero photograph listed twice.
 *
 * So identity is always the Commons file title, never the URL.
 */

/**
 * Commons file title for a URL, or null if it is not a Commons file.
 *
 * Returns the `File:Name` form the Commons API expects, with underscores
 * converted to spaces.
 */
export function commonsTitleFromUrl(url) {
  if (!url) return null;

  let decoded;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // A lone '%' makes decodeURIComponent throw. One malformed URL must not
    // abort a run over several thousand records.
    decoded = url;
  }

  const filePath = decoded.match(/Special:FilePath\/(.+?)(?:\?|$)/);
  if (filePath) return `File:${filePath[1].replace(/_/g, ' ')}`;

  if (decoded.includes('upload.wikimedia.org')) {
    const segments = decoded.split('?')[0].split('/');
    // In a /thumb/ URL the last segment is a resized copy — "800px-Hampi.jpg"
    // is not a file that exists on Commons. The original is one before it.
    const index = decoded.includes('/thumb/') ? segments.length - 2 : segments.length - 1;
    const name = segments[index];
    if (name) return `File:${name.replace(/_/g, ' ')}`;
  }

  return null;
}

/**
 * Drops query strings from a Commons URL.
 *
 * The Wikipedia API appends `utm_source`, `utm_campaign` and friends to the
 * URLs it returns. Storing those means storing analytics parameters for another
 * organisation's campaign in our database and emitting them from our pages.
 */
export function cleanImageUrl(url) {
  if (!url) return null;
  return url.split('?')[0];
}

/**
 * Merges image references, keeping one entry per distinct Commons file.
 *
 * Order is preserved and the first occurrence wins, so the Wikidata P18 image
 * stays the hero rather than being displaced by the article's lead image.
 */
export function dedupeImages(images = []) {
  const seen = new Set();
  const merged = [];

  for (const image of images) {
    const url = cleanImageUrl(image?.commonsUrl);
    if (!url) continue;

    // Fall back to the cleaned URL for anything that is not a Commons file, so
    // an unrecognised host is still deduplicated rather than dropped.
    const identity = commonsTitleFromUrl(url) ?? url;
    if (seen.has(identity)) continue;

    seen.add(identity);
    merged.push({ ...image, commonsUrl: url });
  }

  return merged;
}
