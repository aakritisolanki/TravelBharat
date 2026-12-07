import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';

/**
 * Public site shell.
 *
 * Scoped to the `(site)` route group so `/admin` — which has its own chrome
 * and its own navigation — does not inherit the public header and footer.
 * The group adds no path segment, so URLs are unchanged.
 */
export default function SiteLayout({ children }: LayoutProps<'/'>) {
  return (
    <>
      {/* Lets keyboard users bypass the nav on every page (PRD §25). */}
      <a href="#main" className="skip-link bg-clay-600 rounded-md px-4 py-2 text-white">
        Skip to content
      </a>

      <Header />

      <main id="main" className="flex-1">
        {children}
      </main>

      <Footer />
    </>
  );
}
