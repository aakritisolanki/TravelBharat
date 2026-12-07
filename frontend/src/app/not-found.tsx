import { Container, ButtonLink } from '@/components/ui';

export default function NotFound() {
  return (
    <Container>
      <div className="flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
        <p className="font-display text-clay-300 text-6xl">404</p>
        <h1 className="mt-4 text-3xl">We couldn’t find that page</h1>
        <p className="text-ink-500 mt-3 max-w-md">
          The destination, city or state you are looking for may have moved, or may not be published
          yet.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/explore">Explore India</ButtonLink>
          <ButtonLink href="/search" variant="secondary">
            Search destinations
          </ButtonLink>
        </div>
      </div>
    </Container>
  );
}
