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
      { protocol: 'https', hostname: 'res.cloudinary.com', pathname: '/**' },
      // Local `STORAGE_DRIVER=local` uploads served by the Express API in dev.
      { protocol: 'http', hostname: 'localhost', port: '5000', pathname: '/uploads/**' },
    ],
    formats: ['image/avif', 'image/webp'],
  },
};

export default nextConfig;
