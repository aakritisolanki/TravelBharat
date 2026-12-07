import { ImageResponse } from 'next/og';

/**
 * Default Open Graph card.
 *
 * Every route inherits this unless it defines its own image — destination
 * pages override it with their own photograph via `generateMetadata`. Without
 * a default, a shared link to the homepage, Explore, or a category rendered as
 * a bare text card.
 *
 * Generated with `next/og` rather than checked in as a PNG: it is part of the
 * framework, needs no extra dependency, and the card stays in step with the
 * brand if the palette changes. Social platforms do not reliably render SVG,
 * which is why this produces a raster image.
 */
export const alt = 'TravelBharat — Explore India, One Destination at a Time';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#fbf8f3',
        padding: 72,
        // A restrained band of the brand terracotta down the left edge,
        // rather than a full-bleed gradient (PRD §24).
        borderLeft: '24px solid #9c4a21',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <svg width="52" height="52" viewBox="0 0 28 28" fill="none">
          <path
            d="M6 24V13.5C6 9.36 9.58 6 14 6s8 3.36 8 7.5V24"
            stroke="#9c4a21"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path d="M2 24h24" stroke="#2a3a5c" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="14" cy="14.5" r="2.4" fill="#9c4a21" />
        </svg>
        <div style={{ display: 'flex', fontSize: 38, fontWeight: 600, color: '#1c1917' }}>
          Travel
          <span style={{ color: '#9c4a21' }}>Bharat</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            fontSize: 68,
            lineHeight: 1.1,
            color: '#1c1917',
            letterSpacing: '-0.02em',
            maxWidth: 900,
          }}
        >
          Explore India, one destination at a time.
        </div>
        <div style={{ marginTop: 24, fontSize: 30, color: '#6b6259', maxWidth: 880 }}>
          Tourist destinations across India, organised state by state and city by city.
        </div>
      </div>

      <div style={{ display: 'flex', gap: 28, fontSize: 24, color: '#7a7069' }}>
        <span>Heritage</span>
        <span>Nature</span>
        <span>Religious</span>
        <span>Adventure</span>
      </div>
    </div>,
    size,
  );
}
