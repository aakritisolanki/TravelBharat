import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { Container, ButtonLink } from '@/components/ui';

/**
 * Global 404, for URLs that match no route at all.
 *
 * Routes inside `(site)` resolve to `(site)/not-found.tsx` and already have the
 * public chrome from that group's layout. This one renders under the bare root
 * layout, so it brings its own header and footer rather than leaving an
 * unmatched URL looking like a broken page.
 */
export default function GlobalNotFound() {
  return (
    <>
      <Header />
      <main className="flex-1">
        <Container>
          <div className="flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
            <p className="font-display text-clay-300 text-6xl">404</p>
            <h1 className="mt-4 text-3xl">We couldn’t find that page</h1>
            <p className="text-ink-500 mt-3 max-w-md">
              The page you are looking for may have moved, or may never have existed.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink href="/explore">Explore India</ButtonLink>
              <ButtonLink href="/search" variant="secondary">
                Search destinations
              </ButtonLink>
            </div>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
}
