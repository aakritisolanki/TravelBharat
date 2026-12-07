'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X, Search } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Site header.
 *
 * A client component only because of the mobile menu's open/closed state. The
 * navigation itself is plain links, so it works before hydration and remains
 * crawlable.
 */

const NAV = [
  { href: '/explore', label: 'Explore India' },
  { href: '/categories', label: 'Categories' },
  { href: '/search', label: 'Search' },
];

export function Header() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // The menu closes on the click that navigates (see the mobile links below)
  // rather than by reacting to a pathname change afterwards — the click is the
  // actual event, and reacting to the result would cause a cascading render.

  // Prevent the page behind the mobile menu from scrolling. This one is a
  // genuine effect: it synchronises an external system (the document) with
  // React state.
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="border-line bg-sand-50/90 sticky top-0 z-50 border-b backdrop-blur-sm">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5" aria-label="TravelBharat, home">
          <Logo />
          <span className="font-display text-xl font-semibold tracking-tight">
            Travel<span className="text-clay-600">Bharat</span>
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? 'page' : undefined}
              className={cn(
                'rounded-md px-3 py-2 text-sm transition-colors duration-150',
                isActive(item.href)
                  ? 'text-clay-700 font-medium'
                  : 'text-ink-700 hover:bg-sand-100',
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1">
          <Link
            href="/search"
            className="text-ink-700 hover:bg-sand-100 rounded-md p-2 md:hidden"
            aria-label="Search destinations"
          >
            <Search size={20} aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="text-ink-700 hover:bg-sand-100 rounded-md p-2 md:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? 'Close menu' : 'Open menu'}
          >
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation: a full-width panel rather than a shrunken desktop
          bar, per PRD §23. */}
      <div id="mobile-nav" hidden={!open} className="border-line bg-sand-50 border-t md:hidden">
        <nav aria-label="Mobile" className="mx-auto max-w-7xl px-5 py-3">
          <ul className="flex flex-col">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  className={cn(
                    'border-line block border-b py-3.5 text-base last:border-0',
                    isActive(item.href) ? 'text-clay-700 font-medium' : 'text-ink-900',
                  )}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}

/**
 * Brand mark: a pointed arch over a horizon line — Indo-Islamic architecture
 * plus the idea of a destination, at a size that still reads as a favicon.
 */
function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      className={cn('h-7 w-7', className)}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M6 24V13.5C6 9.36 9.58 6 14 6s8 3.36 8 7.5V24"
        stroke="var(--color-clay-600)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M2 24h24" stroke="var(--color-indigo-700)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="14" cy="14.5" r="2.25" fill="var(--color-clay-600)" />
    </svg>
  );
}

export default Header;
