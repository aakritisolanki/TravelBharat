import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Sources real photographs for the seed dataset from Wikimedia.
 *
 * Run with `npm run images:fetch`. Writes a cache to seeds/data/images.json,
 * which the seed script then reads — so seeding stays offline, deterministic
 * and fast, and we do not hammer Wikimedia on every re-seed.
 *
 * WHY WIKIMEDIA, AND WHY THIS PARTICULAR QUERY
 * A blind image search returns pictures that merely mention the place name.
 * Instead this resolves the destination to its Wikipedia article and takes the
 * images *used in that article* — those have been chosen by editors as
 * depicting the subject, which is a far stronger guarantee that the photo on
 * "Amer Fort" is actually Amer Fort.
 *
 * LICENSING
 * Wikimedia images are freely licensed but nearly all require attribution.
 * Every record here carries artist, licence name and the file description page,
 * which the seed script writes into the image `credit` field. Images whose
 * licence metadata cannot be read are skipped rather than used unattributed.
 */

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), 'data');
const OUTPUT = join(DATA_DIR, 'images.json');

const WIKI_API = 'https://en.wikipedia.org/w/api.php';

// Wikimedia's API policy requires a descriptive User-Agent identifying the
// client and a contact point. Requests without one may be refused.
const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; development seed script) node-fetch';

const MAX_IMAGES_PER_DESTINATION = 4;
const REQUEST_DELAY_MS = 400; // Be a polite API citizen; Wikimedia throttles bursts.

/**
 * Manually verified article titles.
 *
 * The automatic search picked the wrong subject for these — "Munnar Tea
 * Gardens" landed on a road article, "Vittala Temple" on a survey of Karnataka
 * architecture. Each title below was checked against the live API before being
 * added, so the images really do depict the destination.
 *
 * Vittala Temple has no article of its own; Hampi is the narrowest accurate
 * subject. Sam Sand Dunes likewise resolves to the Thar Desert.
 */
const ARTICLE_OVERRIDES = {
  'munnar-tea-gardens': 'Munnar',
  'vittala-temple': 'Hampi',
  'hadimba-devi-temple': 'Hidimba Devi Temple',
  'st-francis-church': 'Church of Saint Francis, Kochi',
  'tiger-hill': 'Tiger Hill, Darjeeling',
  'sam-sand-dunes': 'Thar Desert',
  'alappuzha-backwaters': 'Kerala backwaters',
  'itmad-ud-daulahs-tomb': "Tomb of I'timād-ud-Daulah",
};

/** Files that are decoration, navigation or cartography rather than the subject. */
const EXCLUDED_PATTERNS = [
  /\.svg$/i,
  /\.ogg$/i,
  /\.oga$/i,
  /\.webm$/i,
  /\.pdf$/i,
  /commons-logo/i,
  /wiki(pedia|media|source|quote|voyage)/i,
  /\bicon\b/i,
  /\blogo\b/i,
  /\bflag\b/i,
  /\bmap\b/i,
  /locator/i,
  /disambig/i,
  /question_?book/i,
  /edit-?icon/i,
  /ambox/i,
  /symbol/i,
  /\bseal\b/i,
  /coat_of_arms/i,
  /increase|decrease/i,
  /red_pog|blue_pog/i,
  /portal/i,
  /crystal_clear/i,
  /folder/i,
  /star_(full|empty|half)/i,
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(params) {
  const url = new URL(WIKI_API);
  for (const [key, value] of Object.entries({ format: 'json', formatversion: 2, ...params })) {
    url.searchParams.set(key, String(value));
  }

  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok)
    throw new Error(
      `Wikimedia API ${res.status} for ${url.searchParams.get('titles') ?? url.searchParams.get('gsrsearch')}`,
    );
  return res.json();
}

/** Strips the HTML Wikimedia returns inside extmetadata fields. */
function stripHtml(value) {
  if (!value) return '';
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds the Wikipedia article for a destination.
 *
 * Tries the exact title first (correct for almost every well-known monument),
 * then falls back to a scoped search. Returns the resolved title so the report
 * makes any wrong match visible for review rather than silently accepting it.
 */
async function resolveArticle(name, cityName, stateName, slug) {
  const override = ARTICLE_OVERRIDES[slug];
  if (override) return { title: override, method: 'override' };

  const direct = await api({ action: 'query', titles: name, redirects: 1, prop: 'info' });
  const page = direct.query?.pages?.[0];

  if (page && !page.missing) return { title: page.title, method: 'exact' };

  const search = await api({
    action: 'query',
    list: 'search',
    srsearch: `${name} ${cityName} ${stateName}`,
    srlimit: 1,
  });

  const hit = search.query?.search?.[0];
  return hit ? { title: hit.title, method: 'search' } : null;
}

/** The article's lead image, which is the most reliable depiction of the subject. */
async function getLeadImageTitle(articleTitle) {
  const data = await api({
    action: 'query',
    titles: articleTitle,
    prop: 'pageimages',
    piprop: 'name',
    redirects: 1,
  });

  const name = data.query?.pages?.[0]?.pageimage;
  if (!name) return null;

  // `pageimage` returns the filename with underscores, but the titles from
  // `generator=images` use spaces. Without normalising, the two never compare
  // equal and the lead-image bonus silently never applies.
  return `File:${name.replace(/_/g, ' ')}`;
}

/** Every image used in the article, with URLs and licence metadata. */
async function getArticleImages(articleTitle) {
  const data = await api({
    action: 'query',
    titles: articleTitle,
    redirects: 1,
    generator: 'images',
    gimlimit: 40,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: 1600,
  });

  return data.query?.pages ?? [];
}

function isUsable(page) {
  const title = page.title ?? '';
  if (EXCLUDED_PATTERNS.some((pattern) => pattern.test(title))) return false;

  const info = page.imageinfo?.[0];
  if (!info?.thumburl) return false;

  // Very small files are almost always UI furniture rather than photographs.
  if ((info.thumbwidth ?? 0) < 400) return false;

  return true;
}

/** Words too generic to signal that a filename depicts the subject. */
const STOPWORDS = new Set([
  'the',
  'of',
  'and',
  'fort',
  'temple',
  'palace',
  'caves',
  'cave',
  'beach',
  'lake',
  'valley',
  'pass',
  'church',
  'gate',
  'hill',
  'railway',
  'national',
  'park',
]);

/**
 * Ranks candidate images so the most representative one comes first.
 *
 * Weighting rationale: the article's own lead image is the strongest signal,
 * followed by a filename naming the subject. Landscape orientation is
 * preferred because every place this image is used — card, hero, gallery —
 * is a wide crop, and portrait shots letterbox badly.
 */
function scoreImage(page, leadTitle, destinationName) {
  const info = page.imageinfo[0];
  let score = 0;

  if (leadTitle && page.title === leadTitle) score += 1000;

  const filename = page.title.toLowerCase();
  const tokens = destinationName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));

  if (tokens.length > 0 && tokens.every((token) => filename.includes(token))) score += 300;
  else if (tokens.some((token) => filename.includes(token))) score += 150;

  const width = info.thumbwidth ?? 0;
  const height = info.thumbheight ?? 0;
  if (width > height) score += 80; // landscape
  if (width >= 1200) score += 40;

  // Interior details and diagrams make poor hero images.
  if (
    /\b(door|window|ceiling|inscription|plan|diagram|detail|closeup|close-up)\b/i.test(filename)
  ) {
    score -= 120;
  }

  return score;
}

function toImageRecord(page) {
  const info = page.imageinfo[0];
  const meta = info.extmetadata ?? {};

  const artist = stripHtml(meta.Artist?.value);
  const licence = stripHtml(meta.LicenseShortName?.value);
  const description = stripHtml(meta.ImageDescription?.value);

  // Without a licence we cannot attribute correctly, so we do not use it.
  if (!licence) return null;

  return {
    // Wikimedia appends utm_* tracking params to thumburl. They serve no
    // purpose for us and only fragment the Next.js image cache key.
    url: info.thumburl.split('?')[0],
    sourcePage: info.descriptionurl,
    artist: artist || 'Unknown author',
    licence,
    licenceUrl: stripHtml(meta.LicenseUrl?.value) || null,
    description: description.slice(0, 200),
    fileTitle: page.title,
  };
}

async function fetchForDestination(destination, cityName, stateName) {
  const article = await resolveArticle(destination.name, cityName, stateName, destination.slug);
  if (!article) return { slug: destination.slug, article: null, images: [] };

  const [leadTitle, pages] = await Promise.all([
    getLeadImageTitle(article.title),
    getArticleImages(article.title),
  ]);

  const usable = pages.filter(isUsable);

  // The first image becomes the card thumbnail and the detail-page hero, so it
  // has to be representative — not an incidental interior detail that happened
  // to appear first in the article.
  const scored = usable
    .map((page) => ({ page, score: scoreImage(page, leadTitle, destination.name) }))
    .sort((a, b) => b.score - a.score);

  const images = scored
    .map(({ page }) => toImageRecord(page))
    .filter(Boolean)
    .slice(0, MAX_IMAGES_PER_DESTINATION);

  return {
    slug: destination.slug,
    article: article.title,
    resolvedBy: article.method,
    images,
  };
}

async function run() {
  const [allDestinations, cities, states] = await Promise.all([
    readFile(join(DATA_DIR, 'destinations.json'), 'utf8').then(JSON.parse),
    readFile(join(DATA_DIR, 'cities.json'), 'utf8').then(JSON.parse),
    readFile(join(DATA_DIR, 'states.json'), 'utf8').then(JSON.parse),
  ]);

  const cityBySlug = new Map(cities.map((c) => [c.slug, c]));
  const stateBySlug = new Map(states.map((s) => [s.slug, s]));

  // `--only=slug,slug` re-fetches specific destinations and merges into the
  // existing cache, so correcting one article does not mean re-requesting all
  // 62 and risking a rate limit.
  const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
  const only = onlyArg ? new Set(onlyArg.slice(7).split(',').filter(Boolean)) : null;

  let results = {};
  if (only) {
    try {
      results = JSON.parse(await readFile(OUTPUT, 'utf8')).destinations ?? {};
    } catch {
      console.warn('No existing cache to merge into — writing a fresh one.');
    }
  }

  const destinations = only ? allDestinations.filter((d) => only.has(d.slug)) : allDestinations;

  let withImages = 0;
  let viaSearch = 0;

  for (const [index, destination] of destinations.entries()) {
    const city = cityBySlug.get(destination.city);
    const state = stateBySlug.get(city?.state);

    process.stdout.write(
      `[${String(index + 1).padStart(2)}/${destinations.length}] ${destination.name.padEnd(38)}`,
    );

    try {
      const result = await fetchForDestination(destination, city?.name ?? '', state?.name ?? '');
      results[destination.slug] = result;

      if (result.images.length > 0) withImages += 1;
      if (result.resolvedBy === 'search') viaSearch += 1;

      console.log(
        `${String(result.images.length).padStart(2)} image(s)  <- ${result.article ?? 'NO ARTICLE'}${
          result.resolvedBy === 'search' ? '  [via search]' : ''
        }`,
      );
    } catch (err) {
      console.log(`FAILED: ${err.message}`);
      results[destination.slug] = { slug: destination.slug, article: null, images: [] };
    }

    await sleep(REQUEST_DELAY_MS);
  }

  await writeFile(
    OUTPUT,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        source: 'Wikimedia / English Wikipedia article images',
        note: 'Each image requires attribution. The seed script writes artist, licence and source page into the image credit field.',
        destinations: results,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  const totalWithImages = Object.values(results).filter((r) => r.images?.length > 0).length;

  console.log(
    `\n${withImages}/${destinations.length} processed have images; ${totalWithImages}/${allDestinations.length} in cache overall.`,
  );
  if (viaSearch > 0) {
    console.log(
      `${viaSearch} article(s) resolved by search — check the mapping above and add an ARTICLE_OVERRIDES entry if one is wrong.`,
    );
  }
  console.log(`Written to ${OUTPUT}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
