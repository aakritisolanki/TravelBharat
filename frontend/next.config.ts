import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // The repo root also has a package-lock.json (for the `concurrently` dev
  // script), so Turbopack would otherwise infer the wrong workspace root.
  turbopack: {
    root: path.join(__dirname),
  },

  // Keeps the framework version out of response headers.
  poweredByHeader: false,

  images: {
    // `images.domains` is removed in Next 16 — remotePatterns is the supported
    // form and is stricter (protocol + path are matched, not just the host).
    remotePatterns: [
      // Seed photography (freely licensed, attributed per image record).
      { protocol: 'https', hostname: 'upload.wikimedia.org', pathname: '/**' },
      { protocol: 'https', hostname: 'res.cloudinary.com', pathname: '/**' },
      // Local `STORAGE_DRIVER=local` uploads served by the Express API in dev.
      { protocol: 'http', hostname: 'localhost', port: '5000', pathname: '/uploads/**' },
    ],
    formats: ['image/avif', 'image/webp'],

    /**
     * Next 16 blocks optimising images from loopback and private addresses by
     * default, whatever `remotePatterns` says — the optimiser returns
     * `"url" parameter is not allowed`. That is a sensible default, because on
     * a server it would let a crafted URL pull content off the internal
     * network.
     *
     * In development the ingested images are served by the Express API on
     * http://localhost:5000, so it has to be allowed there. In production
     * images come from Cloudinary over https and this stays false — the
     * environment check is the whole point, not a formality.
     */
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production',

    /**
     * 30 days. Wikimedia rate-limits repeated fetches, so the optimiser should
     * pull each source image rarely and then serve its own cached, resized
     * copies from this origin. Visitors never hit upload.wikimedia.org.
     *
     * For production, re-host to Cloudinary via the backend storage driver
     * rather than depending on Wikimedia at runtime — see README.
     */
    minimumCacheTTL: 2_592_000,
  },

  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

/**
 * The browser origin the client-side search box calls directly. Everything
 * else reaches the API server-side, where CSP does not apply.
 */
const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:5000').origin;
  } catch {
    return 'http://localhost:5000';
  }
})();

/**
 * Content Security Policy.
 *
 * HONEST LIMITATION: `script-src` includes 'unsafe-inline'. Next injects inline
 * bootstrap and flight-data scripts, and removing that would require generating
 * a per-request nonce in `proxy.ts` and threading it through every response —
 * meaningful infrastructure that also forces every page to be dynamically
 * rendered, which would undo the ISR strategy the whole site depends on.
 *
 * So this policy does not stop inline-script injection. What it does stop is
 * arguably the more valuable half: loading script from any other origin,
 * exfiltrating to an arbitrary endpoint (`connect-src`), being framed
 * (`frame-ancestors`), plugin content (`object-src`), and `<base>` hijacking.
 * Combined with React's automatic escaping and the fact that
 * `dangerouslySetInnerHTML` appears in exactly one audited, escaped component,
 * the residual XSS surface is small.
 *
 * A nonce-based policy is the right upgrade if the app ever renders
 * user-authored HTML.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  // Tailwind and next/font emit inline <style>; there is no nonce-free way around it.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://upload.wikimedia.org https://res.cloudinary.com https://*.tile.openstreetmap.org",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  // Stops a response being reinterpreted as a different content type.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Redundant with frame-ancestors, kept for older browsers.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The site needs none of these; denying them shrinks the attack surface.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  // Only meaningful over HTTPS; harmless on localhost.
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

export default nextConfig;
