import type { MetadataRoute } from 'next';
import env from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // The admin surface and the BFF proxy are never public content.
      // `/search` is excluded because query-string result pages would
      // otherwise compete with the canonical content pages in the index.
      disallow: ['/admin', '/admin/', '/api/', '/search?'],
    },
    sitemap: `${env.siteUrl}/sitemap.xml`,
    host: env.siteUrl,
  };
}
