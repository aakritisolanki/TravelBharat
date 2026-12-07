import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Container, EmptyState, Pagination, ButtonLink } from '@/components/ui';
import { CardGrid, DestinationCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import env from '@/lib/env';
import { openGraph } from '@/lib/seo';
import { ApiError } from '@/lib/api';
import { getCategories, getCategory, isApiReachable } from '@/lib/queries';

export const revalidate = 900;

export async function generateStaticParams() {
  // See isApiReachable(): a cached param list plus an unreachable API fails
  // the build outright.
  if (!(await isApiReachable())) return [];

  try {
    const { data } = await getCategories();
    return data.map((category) => ({ slug: category.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/categories/[slug]'>): Promise<Metadata> {
  const { slug } = await params;

  try {
    const { data } = await getCategory(slug);
    const title = `${data.category.name} Destinations in India`;
    const description =
      data.category.description ??
      `Browse ${data.category.name.toLowerCase()} destinations across India.`;

    return {
      title,
      description,
      alternates: { canonical: `/categories/${slug}` },
      openGraph: openGraph({ title, description, url: `/categories/${slug}` }),
    };
  } catch {
    return { title: 'Category not found' };
  }
}

export default async function CategoryPage({
  params,
  searchParams,
}: PageProps<'/categories/[slug]'>) {
  const { slug } = await params;
  const search = await searchParams;

  const rawPage = Array.isArray(search.page) ? search.page[0] : search.page;
  const page = Math.max(1, Number.parseInt(rawPage ?? '1', 10) || 1);

  let payload;
  let meta;
  try {
    const result = await getCategory(slug, { page, limit: 12 });
    payload = result.data;
    meta = result.meta;
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  const { category, destinations } = payload;

  return (
    <Container>
      <div className="pt-8">
        <Breadcrumbs
          items={[
            { label: 'Home', href: '/' },
            { label: 'Categories', href: '/categories' },
            { label: category.name },
          ]}
          siteUrl={env.siteUrl}
        />
      </div>

      <header className="border-line border-b py-10 sm:py-14">
        <span
          className="mb-4 block h-1 w-12 rounded-full"
          style={{ backgroundColor: category.colorAccent ?? 'var(--color-clay-600)' }}
          aria-hidden="true"
        />
        <h1 className="text-4xl sm:text-5xl">{category.name}</h1>
        {category.description && (
          <p className="text-ink-500 mt-4 max-w-3xl text-lg">{category.description}</p>
        )}
        <p className="text-ink-500 mt-6 text-sm">
          {meta?.total ?? category.destinationCount} destination
          {(meta?.total ?? category.destinationCount) === 1 ? '' : 's'}
        </p>
      </header>

      <div className="py-12">
        {destinations.length === 0 ? (
          <EmptyState
            title="No destinations in this category yet"
            description="Nothing has been published under this category."
            action={<ButtonLink href="/categories">Browse other categories</ButtonLink>}
          />
        ) : (
          <>
            <CardGrid>
              {destinations.map((destination, index) => (
                <DestinationCard
                  key={destination._id}
                  destination={destination}
                  priority={index < 2}
                />
              ))}
            </CardGrid>

            <Pagination
              page={meta?.page ?? 1}
              totalPages={meta?.totalPages ?? 1}
              buildHref={(target) =>
                target === 1 ? `/categories/${slug}` : `/categories/${slug}?page=${target}`
              }
            />
          </>
        )}
      </div>
    </Container>
  );
}
