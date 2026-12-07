import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui';
import {
  cityHref,
  destinationHref,
  stateHref,
  type Category,
  type CitySummary,
  type DestinationCard as DestinationCardType,
  type StateSummary,
} from '@/types/api';

/**
 * Card components.
 *
 * Images use `next/image` with explicit `sizes`, so the browser downloads a
 * correctly-sized file rather than a 1600px original at every breakpoint —
 * the single biggest lever on the PRD §26 load-time budget.
 */

/** Matches the grid breakpoints used across the site. */
const CARD_SIZES =
  '(min-width: 1280px) 20vw, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 92vw';

function ImageCredit({ credit }: { credit?: string }) {
  if (!credit) return null;
  return (
    <span className="bg-ink-900/55 pointer-events-none absolute right-1.5 bottom-1 max-w-[85%] truncate rounded px-1.5 py-0.5 text-[10px] leading-tight text-white/90">
      {credit}
    </span>
  );
}

export function DestinationCard({
  destination,
  priority = false,
  showLocation = true,
}: {
  destination: DestinationCardType;
  /** Set on above-the-fold cards only; everything else lazy-loads. */
  priority?: boolean;
  showLocation?: boolean;
}) {
  const image = destination.images?.[0];

  return (
    <article className="group rounded-card border-line shadow-card hover:shadow-raised relative overflow-hidden border bg-white transition-shadow duration-150">
      <div className="bg-sand-100 relative aspect-[4/3] overflow-hidden">
        {image ? (
          <Image
            src={image.url}
            alt={image.alt}
            fill
            sizes={CARD_SIZES}
            priority={priority}
            className="object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="text-ink-400 flex h-full items-center justify-center text-sm">
            No image
          </div>
        )}
        <ImageCredit credit={image?.credit} />
      </div>

      <div className="p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Badge tone="clay">{destination.category.name}</Badge>
          {destination.lesserKnown && <Badge tone="indigo">Lesser known</Badge>}
          {destination.verified && <Badge tone="success">Verified</Badge>}
        </div>

        <h3 className="text-lg leading-snug">
          {/* Stretched link: the whole card is clickable, but only one link is
              exposed to assistive technology and the keyboard. */}
          <Link
            href={destinationHref(destination)}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {destination.name}
          </Link>
        </h3>

        {showLocation && (
          <p className="text-ink-500 mt-1 text-sm">
            {destination.city.name}, {destination.state.name}
          </p>
        )}

        <p className="text-ink-500 mt-2 line-clamp-2 text-sm">{destination.shortDescription}</p>
      </div>
    </article>
  );
}

export function StateCard({ state }: { state: StateSummary }) {
  return (
    <article className="group rounded-card border-line shadow-card hover:shadow-raised relative overflow-hidden border bg-white transition-shadow duration-150">
      <div className="bg-sand-100 relative aspect-[3/2] overflow-hidden">
        {state.heroImage ? (
          <Image
            src={state.heroImage.url}
            alt={state.heroImage.alt}
            fill
            sizes={CARD_SIZES}
            className="object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          // States have no photograph of their own yet; a typographic panel is
          // more honest than borrowing an unrelated destination's image.
          <div className="bg-sand-100 flex h-full items-center justify-center">
            <span className="font-display text-sand-400 text-3xl">{state.name.charAt(0)}</span>
          </div>
        )}
      </div>

      <div className="p-4">
        <div className="mb-1.5 flex items-center gap-2">
          {state.type === 'union-territory' && <Badge tone="indigo">Union Territory</Badge>}
        </div>

        <h3 className="text-lg">
          <Link href={stateHref(state)} className="after:absolute after:inset-0 after:content-['']">
            {state.name}
          </Link>
        </h3>

        {state.shortDescription && (
          <p className="text-ink-500 mt-2 line-clamp-2 text-sm">{state.shortDescription}</p>
        )}

        <p className="text-ink-400 mt-3 text-xs">
          {state.destinationCount} destination{state.destinationCount === 1 ? '' : 's'}
          {state.cityCount > 0 && ` · ${state.cityCount} cit${state.cityCount === 1 ? 'y' : 'ies'}`}
        </p>
      </div>
    </article>
  );
}

export function CityCard({ city }: { city: CitySummary }) {
  return (
    <article className="group rounded-card border-line shadow-card hover:shadow-raised relative overflow-hidden border bg-white p-4 transition-shadow duration-150">
      <h3 className="text-lg">
        <Link href={cityHref(city)} className="after:absolute after:inset-0 after:content-['']">
          {city.name}
        </Link>
      </h3>
      {city.shortDescription && (
        <p className="text-ink-500 mt-2 line-clamp-2 text-sm">{city.shortDescription}</p>
      )}
      <p className="text-ink-400 mt-3 text-xs">
        {city.destinationCount} destination{city.destinationCount === 1 ? '' : 's'}
      </p>
    </article>
  );
}

export function CategoryCard({ category }: { category: Category }) {
  return (
    <article className="group rounded-card border-line shadow-card hover:shadow-raised relative overflow-hidden border bg-white p-5 transition-shadow duration-150">
      {/* Category colour comes from the database, so new categories are styled
          without a code change (PRD §13). */}
      <span
        className="mb-3 block h-1 w-10 rounded-full"
        style={{ backgroundColor: category.colorAccent ?? 'var(--color-clay-600)' }}
        aria-hidden="true"
      />
      <h3 className="text-lg">
        <Link
          href={`/categories/${category.slug}`}
          className="after:absolute after:inset-0 after:content-['']"
        >
          {category.name}
        </Link>
      </h3>
      {category.description && (
        <p className="text-ink-500 mt-2 line-clamp-2 text-sm">{category.description}</p>
      )}
      <p className="text-ink-400 mt-3 text-xs">
        {category.destinationCount} destination{category.destinationCount === 1 ? '' : 's'}
      </p>
    </article>
  );
}

/** Shared responsive grid for every card type. */
export function CardGrid({
  children,
  className,
  columns = 4,
}: {
  children: React.ReactNode;
  className?: string;
  columns?: 3 | 4;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3',
        columns === 4 && 'xl:grid-cols-4',
        className,
      )}
    >
      {children}
    </div>
  );
}
