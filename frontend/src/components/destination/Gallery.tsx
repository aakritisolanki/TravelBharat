'use client';

import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ApiImage } from '@/types/api';

/**
 * Destination image gallery with a keyboard-operable lightbox.
 *
 * Accessibility (PRD §25): the dialog traps nothing by force — instead it is
 * rendered as a modal with aria-modal, closes on Escape, restores focus to the
 * thumbnail that opened it, and supports arrow-key navigation. Every image
 * carries alt text (required at the database level) and its attribution.
 */
export function Gallery({
  images,
  destinationName,
}: {
  images: ApiImage[];
  destinationName: string;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [lastTrigger, setLastTrigger] = useState<HTMLElement | null>(null);

  const close = useCallback(() => {
    setOpenIndex(null);
    // Return focus where the user left it, or their place on the page is lost.
    lastTrigger?.focus();
  }, [lastTrigger]);

  const go = useCallback(
    (delta: number) => {
      setOpenIndex((current) =>
        current === null ? null : (current + delta + images.length) % images.length,
      );
    },
    [images.length],
  );

  useEffect(() => {
    if (openIndex === null) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
    }

    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [openIndex, close, go]);

  if (images.length === 0) return null;

  const current = openIndex === null ? null : images[openIndex];

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {images.map((image, index) => (
          <li key={image._id ?? image.url}>
            <button
              type="button"
              onClick={(event) => {
                setLastTrigger(event.currentTarget);
                setOpenIndex(index);
              }}
              className="group rounded-card border-line bg-sand-100 relative block aspect-[4/3] w-full overflow-hidden border"
              aria-label={`View image ${index + 1} of ${images.length}: ${image.alt}`}
            >
              <Image
                src={image.url}
                alt={image.alt}
                fill
                sizes="(min-width: 1024px) 22vw, (min-width: 640px) 30vw, 45vw"
                loading="lazy"
                className="object-cover transition-transform duration-200 group-hover:scale-[1.04]"
              />
            </button>
          </li>
        ))}
      </ul>

      {current && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${destinationName} gallery`}
          className="bg-ink-900/95 fixed inset-0 z-[60] flex flex-col p-4 sm:p-8"
          onClick={(event) => {
            // Backdrop click closes; clicks inside the figure do not.
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className="flex items-center justify-between text-white/80">
            <p className="text-sm">
              {(openIndex ?? 0) + 1} of {images.length}
            </p>
            <button
              type="button"
              onClick={close}
              autoFocus
              className="rounded-md p-2 hover:bg-white/10"
              aria-label="Close gallery"
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center py-4">
            {images.length > 1 && <NavButton side="left" onClick={() => go(-1)} />}

            <figure className="flex h-full max-w-5xl flex-col items-center justify-center gap-3">
              <div className="relative h-full w-full">
                <Image
                  src={current.url}
                  alt={current.alt}
                  fill
                  sizes="90vw"
                  className="object-contain"
                  priority
                />
              </div>
              <figcaption className="max-w-3xl text-center text-sm text-white/80">
                {current.caption && <span className="block">{current.caption}</span>}
                {current.credit && (
                  <span className="mt-1 block text-xs text-white/55">
                    {current.credit}
                    {current.sourceUrl && (
                      <>
                        {' · '}
                        <a
                          href={current.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline hover:text-white"
                        >
                          Source
                        </a>
                      </>
                    )}
                  </span>
                )}
              </figcaption>
            </figure>

            {images.length > 1 && <NavButton side="right" onClick={() => go(1)} />}
          </div>
        </div>
      )}
    </>
  );
}

function NavButton({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20',
        side === 'left' ? 'left-0' : 'right-0',
      )}
      aria-label={side === 'left' ? 'Previous image' : 'Next image'}
    >
      <Icon size={24} aria-hidden="true" />
    </button>
  );
}

export default Gallery;
