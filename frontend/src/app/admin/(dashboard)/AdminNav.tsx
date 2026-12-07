'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';

/**
 * Admin navigation.
 *
 * Items are filtered by role so an editor is not shown links that would 403.
 * This is presentation only — the API enforces the same rules regardless of
 * what is rendered here.
 */
const ITEMS = [
  { href: '/admin', label: 'Dashboard', exact: true, adminOnly: false },
  { href: '/admin/destinations', label: 'Destinations', adminOnly: false },
  { href: '/admin/states', label: 'States', adminOnly: true },
  { href: '/admin/cities', label: 'Cities', adminOnly: true },
  { href: '/admin/categories', label: 'Categories', adminOnly: true },
];

export function AdminNav({ role }: { role: 'admin' | 'editor' }) {
  const pathname = usePathname();

  const visible = ITEMS.filter((item) => !item.adminOnly || role === 'admin');

  return (
    <nav aria-label="Admin sections" className="border-line border-t">
      <ul className="mx-auto flex w-full max-w-7xl gap-1 overflow-x-auto px-5 sm:px-8">
        {visible.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'block border-b-2 px-3 py-3 text-sm whitespace-nowrap transition-colors duration-150',
                  active
                    ? 'border-clay-600 text-clay-700 font-medium'
                    : 'text-ink-500 hover:text-ink-900 border-transparent',
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
