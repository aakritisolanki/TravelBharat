import type { Metadata } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import env from '@/lib/env';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import './globals.css';

/**
 * Type pairing (PRD §41): a humanist serif for display gives the editorial
 * authority the brief asks for; a neutral grotesque keeps UI and long body
 * copy legible. Two families, no more.
 *
 * `display: 'swap'` renders text immediately in the fallback rather than
 * blocking on the webfont, which protects the §26 load-time budget.
 */
// Fraunces is a variable font, so weight is left unset to load the full axis
// rather than pinning static instances. `weight` and `axes` are mutually
// exclusive for variable fonts and setting both fails the build.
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
      <body className="flex min-h-full flex-col antialiased">
        {/* Lets keyboard users bypass the nav on every page (PRD §25). */}
        <a href="#main" className="skip-link bg-clay-600 rounded-md px-4 py-2 text-white">
          Skip to content
        </a>

        <Header />

        <main id="main" className="flex-1">
          {children}
        </main>

        <Footer />
      </body>
    </html>
  );
}
