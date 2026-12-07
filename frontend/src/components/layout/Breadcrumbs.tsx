import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { JsonLd } from '@/components/JsonLd';

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Breadcrumb trail for the India → State → City → Destination hierarchy.
 *
 * Also emits BreadcrumbList JSON-LD, which is what actually produces the
 * breadcrumb trail in search results rather than a bare URL (PRD §22).
 */
export function Breadcrumbs({ items, siteUrl }: { items: Crumb[]; siteUrl: string }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      ...(item.href ? { item: `${siteUrl}${item.href}` } : {}),
    })),
  };

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="text-ink-500 flex flex-wrap items-center gap-1 text-sm">
          {items.map((item, index) => {
            const isLast = index === items.length - 1;
            return (
              <li key={`${item.label}-${index}`} className="flex items-center gap-1">
                {index > 0 && (
                  <ChevronRight size={14} className="text-ink-400" aria-hidden="true" />
                )}
                {item.href && !isLast ? (
                  <Link href={item.href} className="hover:text-clay-700">
                    {item.label}
                  </Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined} className="text-ink-700">
                    {item.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <JsonLd data={jsonLd} />
    </>
  );
}

export default Breadcrumbs;
