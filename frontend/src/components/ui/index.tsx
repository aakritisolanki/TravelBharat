import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Small UI primitives.
 *
 * Kept in one file because each is a handful of lines; a directory of
 * ten-line files would be more navigation than substance. A component library
 * was deliberately not installed (ARCHITECTURE.md §9) — PRD §24 asks for a
 * non-generic look, which is easier to reach by owning these outright.
 */

/* ---------------------------------------------------------------- Section */

export function Section({
  title,
  description,
  action,
  children,
  className,
  headingLevel: Heading = 'h2',
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  headingLevel?: 'h2' | 'h3';
}) {
  return (
    <section className={cn('py-14 sm:py-20', className)}>
      {(title || action) && (
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            {title && <Heading className="text-2xl sm:text-3xl">{title}</Heading>}
            {description && <p className="text-ink-500 mt-2 max-w-2xl">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-7xl px-5 sm:px-8', className)}>{children}</div>;
}

/* ----------------------------------------------------------------- Button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost';
type ButtonSize = 'sm' | 'md';

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-clay-600 text-white hover:bg-clay-700',
  secondary: 'border border-line-strong bg-white text-ink-900 hover:bg-sand-100',
  ghost: 'text-clay-600 hover:bg-clay-50',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-sm',
  md: 'px-5 py-2.5 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ComponentProps<'button'> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      className={cn(buttonBase, buttonVariants[variant], buttonSizes[size], className)}
      {...props}
    />
  );
}

/** A link styled as a button. Uses an anchor so it stays keyboard- and SEO-correct. */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <Link
      className={cn(buttonBase, buttonVariants[variant], buttonSizes[size], className)}
      {...props}
    />
  );
}

/* ------------------------------------------------------------------ Badge */

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'clay' | 'indigo' | 'success';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-sand-100 text-ink-700 border-line',
    clay: 'bg-clay-50 text-clay-700 border-clay-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    success: 'bg-success-50 text-success-600 border-success-600/25',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------- Skeletons */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('bg-sand-200 animate-pulse rounded', className)} aria-hidden="true" />;
}

/** Card-shaped placeholder used by route-level loading states (PRD §30). */
export function CardSkeleton() {
  return (
    <div className="rounded-card border-line overflow-hidden border bg-white">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2 p-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
      </div>
    </div>
  );
}

export function CardGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      role="status"
      aria-label="Loading"
    >
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ Empty state */

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-card border-line-strong border border-dashed bg-white/60 px-6 py-16 text-center">
      <h3 className="text-ink-900 text-lg">{title}</h3>
      {description && <p className="text-ink-500 mx-auto mt-2 max-w-md text-sm">{description}</p>}
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------- Pagination */

/**
 * Server-rendered pagination — plain links, so it works without JavaScript and
 * each page is independently crawlable and shareable.
 */
export function Pagination({
  page,
  totalPages,
  buildHref,
}: {
  page: number;
  totalPages: number;
  buildHref: (page: number) => string;
}) {
  if (totalPages <= 1) return null;

  // A compact window around the current page, always including first and last.
  const pages = new Set<number>([1, totalPages, page, page - 1, page + 1]);
  const visible = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);

  return (
    <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-1">
      {page > 1 && (
        <Link
          href={buildHref(page - 1)}
          rel="prev"
          className="text-ink-700 hover:bg-sand-100 rounded-md px-3 py-2 text-sm"
        >
          Previous
        </Link>
      )}

      {visible.map((p, index) => (
        <span key={p} className="flex items-center">
          {index > 0 && visible[index - 1] !== p - 1 && (
            <span className="text-ink-400 px-2" aria-hidden="true">
              …
            </span>
          )}
          <Link
            href={buildHref(p)}
            aria-current={p === page ? 'page' : undefined}
            className={cn(
              'rounded-md px-3.5 py-2 text-sm',
              p === page ? 'bg-clay-600 font-medium text-white' : 'text-ink-700 hover:bg-sand-100',
            )}
          >
            {p}
          </Link>
        </span>
      ))}

      {page < totalPages && (
        <Link
          href={buildHref(page + 1)}
          rel="next"
          className="text-ink-700 hover:bg-sand-100 rounded-md px-3 py-2 text-sm"
        >
          Next
        </Link>
      )}
    </nav>
  );
}
