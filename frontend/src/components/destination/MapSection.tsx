'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui';

/**
 * Loads the Leaflet map only in the browser.
 *
 * `ssr: false` is only permitted in a client component, which is the sole
 * reason this thin wrapper exists — the destination page itself stays a server
 * component. The map bundle is therefore fetched only on pages that have
 * coordinates, and only after the page is interactive.
 */
const MapView = dynamic(() => import('./MapView').then((mod) => mod.MapView), {
  ssr: false,
  loading: () => <Skeleton className="rounded-card h-[380px] w-full" />,
});

export function MapSection({
  latitude,
  longitude,
  name,
  location,
}: {
  latitude: number;
  longitude: number;
  name: string;
  location?: string;
}) {
  return <MapView latitude={latitude} longitude={longitude} name={name} location={location} />;
}

export default MapSection;
