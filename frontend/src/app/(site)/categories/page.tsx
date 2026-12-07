import type { Metadata } from 'next';
import { Container, EmptyState } from '@/components/ui';
import { CardGrid, CategoryCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import env from '@/lib/env';
import { getCategories } from '@/lib/queries';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Destination Categories',
  description:
    'Browse Indian tourist destinations by category — heritage sites, natural attractions, religious landmarks and adventure destinations.',
  alternates: { canonical: '/categories' },
};

export default async function CategoriesPage() {
  const categories = await getCategories()
    .then((result) => result.data)
    .catch(() => []);

  return (
    <Container>
      <div className="pt-8">
        <Breadcrumbs
          items={[{ label: 'Home', href: '/' }, { label: 'Categories' }]}
          siteUrl={env.siteUrl}
        />
      </div>

      <header className="max-w-3xl py-10 sm:py-14">
        <h1 className="text-4xl sm:text-5xl">Categories</h1>
        <p className="text-ink-500 mt-4 text-lg">
          Every destination is classified, so you can browse by the kind of place rather than by
          where it is.
        </p>
      </header>

      <div className="pb-20">
        {categories.length === 0 ? (
          <EmptyState
            title="No categories available"
            description="The catalogue could not be loaded. Please try again shortly."
          />
        ) : (
          <CardGrid columns={4}>
            {categories.map((category) => (
              <CategoryCard key={category._id} category={category} />
            ))}
          </CardGrid>
        )}
      </div>
    </Container>
  );
}
