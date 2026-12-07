/**
 * URL slug generation.
 *
 * Slugs are part of the public URL contract (`/india/rajasthan/jaipur/amer-fort`)
 * and are indexed, so they must be stable, lowercase and ASCII-safe.
 */

/**
 * Converts a display name into a URL-safe slug.
 *
 * Diacritics are folded rather than stripped, so "Bengalūru" becomes
 * "bengaluru" and not "bengalru".
 *
 * @param {string} input
 * @returns {string} Empty string when the input yields no usable characters.
 */
export function slugify(input) {
  if (input === null || input === undefined) return '';

  return String(input)
    .normalize('NFKD') // Split accented characters into base + combining mark.
    .replace(/[̀-ͯ]/g, '') // Drop the combining marks.
    .replace(/['‘’]/g, '') // Humayun's Tomb -> humayuns-tomb.
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') // Everything else becomes a separator.
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Slugifies a name, falling back to a caller-supplied value when the name
 * contains no Latin characters at all (for example a purely Devanagari name).
 * Without this, a non-Latin name would produce an empty slug and violate the
 * `required` constraint with an unhelpful message.
 *
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
export function slugifyWithFallback(name, fallback) {
  const slug = slugify(name);
  return slug || slugify(fallback);
}

/**
 * Appends a numeric suffix to make a slug unique within a set of existing slugs.
 * Used when an admin creates a second "City Palace" in the same city.
 *
 * @param {string} base
 * @param {(candidate: string) => Promise<boolean>} exists
 *        Resolves true when the candidate slug is already taken.
 * @param {number} [maxAttempts=50]
 * @returns {Promise<string>}
 */
export async function uniqueSlug(base, exists, maxAttempts = 50) {
  if (!(await exists(base))) return base;

  for (let suffix = 2; suffix <= maxAttempts; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!(await exists(candidate))) return candidate;
  }

  throw new Error(`Could not derive a unique slug from "${base}" after ${maxAttempts} attempts`);
}

export default slugify;
