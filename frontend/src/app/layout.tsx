import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import env from '@/lib/env';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

/**
 * Root metadata. `metadataBase` is what makes Open Graph and canonical URLs
 * resolve to absolute URLs on every child route, so it must be set here.
 * The full SEO treatment (OG images, JSON-LD, per-route canonicals) lands in
 * Phase 7; this is the foundation those build on.
 */
export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: {
    default: 'TravelBharat — Explore India, One Destination at a Time',
    template: '%s | TravelBharat',
  },
  description:
    'Discover tourist destinations across India, organised state by state and city by city — heritage sites, natural attractions, religious landmarks and adventure destinations.',
  applicationName: 'TravelBharat',
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
