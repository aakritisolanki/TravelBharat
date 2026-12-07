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
     * 30 days. Wikimedia rate-limits repeated fetches, so the optimiser should
     * pull each source image rarely and then serve its own cached, resized
     * copies from this origin. Visitors never hit upload.wikimedia.org.
     *
     * For production, re-host to Cloudinary via the backend storage driver
     * rather than depending on Wikimedia at runtime — see README.
     */
    minimumCacheTTL: 2_592_000,
  },
};

export default nextConfig;
