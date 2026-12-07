/**
 * Frontend environment access.
 *
 * `NEXT_PUBLIC_*` values must be referenced as full literal property accesses
 * (not `process.env[key]`) because Next.js inlines them at build time by
 * static analysis — a computed lookup would silently resolve to undefined in
 * the browser bundle.
 */

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env.local and set it.`,
    );
  }
  return value;
}

/** Strips any trailing slash so callers can always join with a leading "/". */
function normalizeUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

export const env = {
  /** Server-side API base. Never exposed to the browser. */
  apiBaseUrl: normalizeUrl(
    required('API_BASE_URL', process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL),
  ),

  /** Browser-visible API base, for client components. */
  publicApiBaseUrl: normalizeUrl(
    required('NEXT_PUBLIC_API_BASE_URL', process.env.NEXT_PUBLIC_API_BASE_URL),
  ),

  /** Canonical public origin — metadataBase, canonicals, sitemap, OG URLs. */
  siteUrl: normalizeUrl(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),

  isProduction: process.env.NODE_ENV === 'production',
} as const;

export default env;
