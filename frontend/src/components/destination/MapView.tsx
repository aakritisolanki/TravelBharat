'use client';

import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import { Icon } from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Destination map — Leaflet with OpenStreetMap tiles (PRD §17).
 *
 * No API key and no billing, unlike Google Maps. Loaded through a dynamic
 * import with ssr:false by its parent, because Leaflet touches `window` at
 * module scope and would crash a server render; that also keeps the ~40KB
 * bundle off every page that has no map.
 */

/**
 * Leaflet's default marker resolves its icon via a bundler-relative URL that
 * breaks under Next's asset pipeline, producing invisible markers. Defining
 * the icon inline as a data URI avoids the broken path entirely.
 */
const markerIcon = new Icon({
  iconUrl:
    'data:image/svg+xml;base64,' +
    btoa(
      `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="42" viewBox="0 0 30 42">
        <path d="M15 0C6.7 0 0 6.7 0 15c0 11 15 27 15 27s15-16 15-27c0-8.3-6.7-15-15-15z" fill="#9C4A21"/>
        <circle cx="15" cy="15" r="5.5" fill="#FBF8F3"/>
      </svg>`,
    ),
  iconSize: [30, 42],
  iconAnchor: [15, 42],
  popupAnchor: [0, -38],
});

export function MapView({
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
  return (
    <div className="rounded-card border-line h-[380px] w-full overflow-hidden border">
      <MapContainer
        center={[latitude, longitude]}
        zoom={13}
        scrollWheelZoom={false} // Otherwise the map hijacks page scrolling.
        className="h-full w-full"
        // Leaflet's own container is focusable and keyboard-pannable.
        keyboard
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <Marker position={[latitude, longitude]} icon={markerIcon}>
          <Popup>
            <strong>{name}</strong>
            {location && (
              <>
                <br />
                {location}
              </>
            )}
          </Popup>
        </Marker>
      </MapContainer>
    </div>
  );
}

export default MapView;
