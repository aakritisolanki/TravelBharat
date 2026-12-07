/**
 * Entity normalisation.
 *
 * Turns raw source records into a comparable shape. This is the step that
 * makes deduplication possible: "Amber Fort", "Amer Fort" and
 * "Āmer Fort, Jaipur" have to reduce to the same key before anything can
 * notice they are the same place.
 *
 * Nothing here invents data. Every function either transforms a value that
 * was supplied or returns null.
 */

/** Words that carry no distinguishing meaning in an Indian attraction name. */
const NOISE_WORDS = new Set([
  'the',
  'of',
  'at',
  'in',
  'and',
  'a',
  'an',
  // Generic descriptors that appear inconsistently across sources.
  'fort',
  'palace',
  'temple',
  'mandir',
  'masjid',
  'mosque',
  'church',
  'basilica',
  'monastery',
  'gompa',
  'vihara',
  'gurdwara',
  'museum',
  'park',
  'national',
  'sanctuary',
  'wildlife',
  'lake',
  'falls',
  'waterfall',
  'beach',
  'caves',
  'cave',
  'tomb',
  'mausoleum',
  'complex',
  'site',
  'monument',
  'memorial',
  'garden',
  'gardens',
]);

/**
 * Common transliteration variants. Indian place names reach us through several
 * romanisation conventions, and these differences are systematic rather than
 * arbitrary — so they can be folded rather than guessed at.
 */
const TRANSLITERATION_RULES = [
  [/ph/g, 'f'],
  [/aa+/g, 'a'],
  [/ee+/g, 'i'],
  [/oo+/g, 'u'],
  [/ck/g, 'k'],
  [/kh/g, 'k'],
  [/gh/g, 'g'],
  [/th/g, 't'],
  [/dh/g, 'd'],
  [/bh/g, 'b'],
  [/sh/g, 's'],
  [/ksh/g, 'ks'],
  [/v/g, 'w'],
  [/z/g, 'j'],
  [/y/g, 'i'],
  [/([a-z])\1+/g, '$1'], // collapse any remaining doubles
];

/** Strips diacritics and lowercases. */
export function foldAccents(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * A loose key for detecting that two names refer to the same place.
 *
 * It drops generic type words and folds *systematic* romanisation differences,
 * so "Mehrangarh" matches "Mehrangarh Fort" and "Kashi Vishwanath" matches
 * "Kasi Viswanath".
 *
 * Two limits worth knowing, because both are load-bearing:
 *
 *  - It produces FALSE POSITIVES by design. Dropping type words means two
 *    genuinely different temples in one city can share a key, so a match is a
 *    candidate for review, never proof.
 *  - It does NOT fold inserted or elided letters — "Amber"/"Amer",
 *    "Qutb"/"Qutub" produce different keys. Those are not systematic patterns
 *    and a rule for them would merge unrelated names; `editDistance` catches
 *    them instead, at review confidence only.
 */
export function comparisonKey(name) {
  const folded = foldAccents(name)
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  const meaningful = folded.split(' ').filter((word) => word.length > 1 && !NOISE_WORDS.has(word));

  // If stripping noise words leaves nothing, the name WAS the type word
  // (e.g. "Red Fort" -> "red"). Fall back to the unfiltered form.
  const words = meaningful.length > 0 ? meaningful : folded.split(' ').filter(Boolean);

  return words
    .map((word) => TRANSLITERATION_RULES.reduce((w, [re, to]) => w.replace(re, to), word))
    .sort()
    .join('-');
}

/**
 * Levenshtein distance, capped for early exit.
 *
 * Rule-based folding has a hard limit: "Amber Fort" and "Amer Fort" differ by
 * an inserted consonant, which is not a systematic transliteration pattern.
 * Adding a bespoke `mb -> m` rule would fold unrelated names together, so
 * near-misses are measured instead — and used only to raise a record for
 * review, never to merge one automatically.
 */
export function editDistance(a, b, max = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;

    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
      rowMin = Math.min(rowMin, current[j]);
    }

    // Every path through this row already exceeds the cap.
    if (rowMin > max) return max + 1;
    previous = current;
  }

  return previous[b.length];
}

/** Great-circle distance in metres. Used to corroborate name matches. */
export function distanceMetres(a, b) {
  if (!a || !b) return Infinity;
  const R = 6_371_000;
  const toRad = (d) => (d * Math.PI) / 180;

  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const h = Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Parses a Wikidata `Point(lon lat)` literal.
 * Returns null rather than a partial value if it cannot be read.
 */
export function parsePoint(literal) {
  const match = /Point\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/.exec(String(literal ?? ''));
  if (!match) return null;

  const longitude = Number.parseFloat(match[1]);
  const latitude = Number.parseFloat(match[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  return { latitude, longitude };
}

/**
 * India's land territory, including the island UTs, with a small margin.
 * A coordinate outside this is a data error — Wikidata does contain sign-flipped
 * and swapped-axis coordinates — and must not be imported as a real location.
 */
const INDIA_BOUNDS = { minLat: 6.0, maxLat: 37.6, minLon: 68.0, maxLon: 97.5 };

export function isPlausibleIndianCoordinate(point) {
  if (!point) return false;
  return (
    point.latitude >= INDIA_BOUNDS.minLat &&
    point.latitude <= INDIA_BOUNDS.maxLat &&
    point.longitude >= INDIA_BOUNDS.minLon &&
    point.longitude <= INDIA_BOUNDS.maxLon
  );
}

/** Collapses whitespace and trims; returns null for anything empty. */
export function cleanText(value, maxLength = Infinity) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text.length === 0) return null;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

/**
 * Strips a trailing parenthetical disambiguator from a Wikipedia-style title:
 * "Vittala Temple (Hampi)" -> "Vittala Temple".
 */
export function stripDisambiguator(name) {
  return cleanText(String(name ?? '').replace(/\s*\([^)]*\)\s*$/, '')) ?? name;
}
