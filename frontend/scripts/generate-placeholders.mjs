/**
 * Generates the placeholder gallery artwork referenced by the seed data.
 *
 * Decision D-2 (image sourcing) is still open, so the seeded dataset points at
 * these rather than at real photographs. They are deliberately abstract and
 * clearly graphic — nobody should mistake one for a photograph of a real place.
 *
 * Run with:  npm run generate:placeholders
 *
 * Output:    public/placeholders/<category>-<1|2|3>.svg
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'placeholders');

/** Accent colours mirror those seeded in categories.json. */
const CATEGORIES = {
  heritage: { accent: '#8C5A2B', wash: '#F4EDE3' },
  nature: { accent: '#2F6B4F', wash: '#E9F0E9' },
  religious: { accent: '#9C6B1F', wash: '#F6EFE1' },
  adventure: { accent: '#2C4F73', wash: '#E7EDF3' },
};

const W = 1200;
const H = 800;

/** Variant 1 — a jaali-style lattice of pointed arches. */
function lattice(accent) {
  const cols = 7;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;
  const shapes = [];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = c * cw + cw * 0.18;
      const y = r * ch + ch * 0.18;
      const w = cw * 0.64;
      const h = ch * 0.64;
      // A pointed arch: straight sides, two curves meeting at an apex.
      shapes.push(
        `<path d="M${x} ${y + h} L${x} ${y + h * 0.45} Q${x} ${y} ${x + w / 2} ${y} Q${x + w} ${y} ${x + w} ${y + h * 0.45} L${x + w} ${y + h} Z" fill="none" stroke="${accent}" stroke-width="2.5" opacity="${0.18 + ((r + c) % 3) * 0.12}"/>`,
      );
    }
  }
  return shapes.join('\n    ');
}

/** Variant 2 — layered ridgelines receding into the distance. */
function ridges(accent) {
  const layers = [
    { y: 0.58, opacity: 0.14 },
    { y: 0.68, opacity: 0.22 },
    { y: 0.78, opacity: 0.32 },
    { y: 0.88, opacity: 0.45 },
  ];

  return layers
    .map(({ y, opacity }, index) => {
      const base = H * y;
      const amp = 90 - index * 16;
      const step = W / 6;
      let d = `M0 ${base}`;
      for (let i = 0; i < 6; i += 1) {
        const cx = step * i + step / 2;
        const cy = base - (i % 2 === 0 ? amp : amp * 0.45);
        d += ` Q${cx} ${cy} ${step * (i + 1)} ${base}`;
      }
      d += ` L${W} ${H} L0 ${H} Z`;
      return `<path d="${d}" fill="${accent}" opacity="${opacity}"/>`;
    })
    .join('\n    ');
}

/** Variant 3 — a concentric medallion, loosely a mandala/rose-window motif. */
function medallion(accent) {
  const cx = W / 2;
  const cy = H / 2;
  const rings = [320, 250, 180, 110, 50]
    .map(
      (r, i) =>
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-width="${i === 4 ? 3 : 2}" opacity="${0.16 + i * 0.08}"/>`,
    )
    .join('\n    ');

  const spokes = Array.from({ length: 16 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 16;
    const x1 = cx + Math.cos(angle) * 110;
    const y1 = cy + Math.sin(angle) * 110;
    const x2 = cx + Math.cos(angle) * 320;
    const y2 = cy + Math.sin(angle) * 320;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${accent}" stroke-width="1.5" opacity="0.2"/>`;
  }).join('\n    ');

  return `${rings}\n    ${spokes}`;
}

const VARIANTS = [lattice, ridges, medallion];

function buildSvg(categoryName, variantIndex) {
  const { accent, wash } = CATEGORIES[categoryName];
  const motif = VARIANTS[variantIndex](accent);

  const article = /^[aeiou]/.test(categoryName) ? 'an' : 'a';

  // role="img" + <title> keeps the graphic announced sensibly if it is ever
  // inlined; when used via <img> the alt attribute takes precedence.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
  <title id="t">Placeholder graphic for ${article} ${categoryName} destination</title>
  <rect width="${W}" height="${H}" fill="${wash}"/>
  <g>
    ${motif}
  </g>
  <rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="${accent}" stroke-width="1" opacity="0.25"/>
</svg>
`;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  let written = 0;
  for (const category of Object.keys(CATEGORIES)) {
    for (let variant = 0; variant < VARIANTS.length; variant += 1) {
      const filename = `${category}-${variant + 1}.svg`;
      await writeFile(join(OUT_DIR, filename), buildSvg(category, variant), 'utf8');
      written += 1;
    }
  }

  console.warn(`Wrote ${written} placeholder graphics to public/placeholders/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
