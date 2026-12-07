'use client';

import { useEffect } from 'react';
import { Container, Button, ButtonLink } from '@/components/ui';

/**
 * Route-level error boundary.
 *
 * Shows a friendly message and a way forward — never the raw error (PRD §29).
 * The real detail goes to the console for developers and would go to an error
 * reporter in production.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Route error:', error);
  }, [error]);

  return (
    <Container>
      <div className="flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
        <h1 className="text-3xl">Something went wrong</h1>
        <p className="text-ink-500 mt-3 max-w-md">
          We couldn’t load this page. This is usually temporary — trying again often works.
        </p>

        {error.digest && (
          // Safe to surface: an opaque id for correlating with server logs,
          // not the error message itself.
          <p className="text-ink-400 mt-4 font-mono text-xs">Reference: {error.digest}</p>
        )}

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button onClick={reset}>Try again</Button>
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
      </div>
    </Container>
  );
}
