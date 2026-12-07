import type { Metadata } from 'next';
import { Container, EmptyState, Section } from '@/components/ui';
import { CardGrid, StateCard } from '@/components/cards';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import env from '@/lib/env';
import { openGraph } from '@/lib/seo';
import { getStates, getStats } from '@/lib/queries';
import type { Region, StateSummary } from '@/types/api';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Explore India — States & Union Territories',
  description:
    'Browse every Indian state and union territory covered by TravelBharat, grouped by region, with destination and city counts for each.',
  alternates: { canonical: '/explore' },
  openGraph: openGraph({
    title: 'Explore India — States & Union Territories',
    description: 'Browse Indian states and union territories, grouped by region.',
    url: '/explore',
  }),
};

/** Display order and labels for the region groupings used by the API. */
const REGION_ORDER: { key: Region; label: string; blurb: string }[] = [
  {
    key: 'north',
    label: 'North India',
    blurb: 'The Himalaya, the Gangetic plain and the Thar Desert.',
  },
  {
    key: 'west',
    label: 'West India',
    blurb: 'The Konkan and Malabar coasts and the Deccan plateau.',
  },
  {
    key: 'south',
    label: 'South India',
    blurb: 'Dravidian temple towns, the Western Ghats and long coastlines.',
  },
  { key: 'east', label: 'East India', blurb: 'The Ganges delta and the eastern Himalaya.' },
  {
    key: 'northeast',
    label: 'North-East India',
    blurb: 'The states beyond the Siliguri corridor.',
  },
  {
    key: 'central',
    label: 'Central India',
    blurb: 'The Vindhyas, Satpuras and the country’s forested heart.',
  },
];

export default async function ExplorePage() {
  // 60 is the API's page cap and comfortably covers all 36 states and UTs.
  const [statesResult, statsResult] = await Promise.allSettled([
    getStates({ limit: 60 }),
    getStats(),
  ]);

  const states = statesResult.status === 'fulfilled' ? statesResult.value.data : [];
  const stats = statsResult.status === 'fulfilled' ? statsResult.value.data : null;

  const byRegion = new Map<Region, StateSummary[]>();
  for (const state of states) {
    const group = byRegion.get(state.region) ?? [];
    group.push(state);
    byRegion.set(state.region, group);
  }

  return (
    <Container>
      <div className="pt-8">
        <Breadcrumbs
          items={[{ label: 'Home', href: '/' }, { label: 'Explore India' }]}
          siteUrl={env.siteUrl}
        />
      </div>

      <header className="max-w-3xl py-10 sm:py-14">
        <h1 className="text-4xl sm:text-5xl">Explore India</h1>
        <p className="text-ink-500 mt-4 text-lg">
          Every state and union territory we cover, grouped by region. Pick one to see its cities
          and destinations.
        </p>
        {stats && (
          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
            <Stat label="States" value={stats.states} />
            <Stat label="Union Territories" value={stats.unionTerritories} />
            <Stat label="Cities" value={stats.cities} />
            <Stat label="Destinations" value={stats.destinations} />
          </dl>
        )}
      </header>

      {states.length === 0 ? (
        <div className="pb-24">
          <EmptyState
            title="No states available"
            description="The catalogue could not be loaded. Please try again shortly."
          />
        </div>
      ) : (
        <div className="pb-12">
          {REGION_ORDER.filter((region) => byRegion.has(region.key)).map((region) => (
            <Section
              key={region.key}
              title={region.label}
              description={region.blurb}
              className="border-line border-t first:border-t-0"
            >
              <CardGrid columns={3}>
                {byRegion.get(region.key)!.map((state) => (
                  <StateCard key={state._id} state={state} />
                ))}
              </CardGrid>
            </Section>
          ))}
        </div>
      )}
    </Container>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-ink-500 text-sm">{label}</dt>
      <dd className="font-display text-clay-700 text-3xl font-semibold">{value}</dd>
    </div>
  );
}
