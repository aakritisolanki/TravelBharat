import type { Metadata } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import env from '@/lib/env';
import './globals.css';

/**
 * Root layout — document shell only.
 *
 * The public header and footer deliberately live in `(site)/layout.tsx`, not
 * here. Putting them at the root rendered the whole public chrome underneath
 * the admin dashboard, giving admin pages two headers and a site footer. Route
 * groups let `/admin` and the public site have completely separate shells while
 * still sharing this document, fonts and stylesheet.
 */

/**
 * Type pairing (PRD §41): a humanist serif for display gives the editorial
 * authority the brief asks for; a neutral grotesque keeps UI and long body
 * copy legible. Two families, no more.
 *
 * `display: 'swap'` renders text immediately in the fallback rather than
 * blocking on the webfont, which protects the §26 load-time budget.
 *
 * Fraunces is variable, so weight is left unset to load the full axis —
 * `weight` and `axes` are mutually exclusive for variable fonts.
 */
const fraunces = Fraunces({
  variable: '--font-fraunces',
  subsets: ['latin'],
  display: 'swap',
});

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: {
    default: 'TravelBharat — Explore India, One Destination at a Time',
    template: '%s | TravelBharat',
  },
  description:
    'Discover tourist destinations across India, organised state by state and city by city — heritage sites, natural attractions, religious landmarks and adventure destinations.',
  applicationName: 'TravelBharat',
  keywords: [
    'India tourism',
    'Indian tourist destinations',
    'heritage sites India',
    'places to visit in India',
    'state wise tourist places',
  ],
  openGraph: {
    type: 'website',
    siteName: 'TravelBharat',
    locale: 'en_IN',
  },
  twitter: { card: 'summary_large_image' },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${inter.variable} h-full`}>
      <body className="flex min-h-full flex-col antialiased">{children}</body>
    </html>
  );
}
