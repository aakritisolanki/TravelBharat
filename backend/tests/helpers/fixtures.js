import { User, State, City, Category, Destination, USER_ROLES } from '../../src/models/index.js';
import { toGeoPoint } from '../../src/models/schemas/geoPoint.schema.js';

export const ADMIN_PASSWORD = 'admin-password-123';
export const EDITOR_PASSWORD = 'editor-password-123';

/**
 * Builds a small but complete content graph plus one admin and one editor.
 *
 * Deliberately includes an UNPUBLISHED destination that is also listed as a
 * curated nearby attraction — the exact case flagged at the end of Phase 3,
 * which the public API must filter out.
 */
export async function createFixtures() {
  const [admin, editor] = await Promise.all([
    User.create({
      name: 'Admin',
      email: 'admin@test.local',
      password: ADMIN_PASSWORD,
      role: USER_ROLES.ADMIN,
    }),
    User.create({
      name: 'Editor',
      email: 'editor@test.local',
      password: EDITOR_PASSWORD,
      role: USER_ROLES.EDITOR,
    }),
  ]);

  const rajasthan = await State.create({
    name: 'Rajasthan',
    type: 'state',
    region: 'north',
    capital: 'Jaipur',
    featured: true,
  });

  const kerala = await State.create({
    name: 'Kerala',
    type: 'state',
    region: 'south',
    capital: 'Thiruvananthapuram',
  });

  const delhi = await State.create({
    name: 'Delhi',
    type: 'union-territory',
    region: 'north',
    capital: 'New Delhi',
  });

  const jaipur = await City.create({ name: 'Jaipur', state: rajasthan._id, featured: true });
  const kochi = await City.create({ name: 'Kochi', state: kerala._id });

  const heritage = await Category.create({ name: 'Heritage', sortOrder: 1 });
  const nature = await Category.create({ name: 'Nature', sortOrder: 2 });
  const disabled = await Category.create({ name: 'Retired', sortOrder: 9, isActive: false });

  const base = {
    description: 'A full description used by the detail page.',
    images: [{ url: '/placeholders/heritage-1.svg', alt: 'Placeholder', isPrimary: true }],
    sources: [{ label: 'Test source' }],
  };

  // Unpublished, yet referenced below as a curated nearby attraction.
  const nahargarh = await Destination.create({
    ...base,
    name: 'Nahargarh Fort',
    shortDescription: 'A hilltop fort.',
    city: jaipur._id,
    category: heritage._id,
    coordinates: toGeoPoint(26.9374, 75.8153),
    published: false,
  });

  const hawaMahal = await Destination.create({
    ...base,
    name: 'Hawa Mahal',
    shortDescription: 'A screen of latticed windows.',
    city: jaipur._id,
    category: heritage._id,
    coordinates: toGeoPoint(26.9239, 75.8267),
    published: true,
    tags: ['unesco'],
  });

  const amerFort = await Destination.create({
    ...base,
    name: 'Amer Fort',
    shortDescription: 'A hill fort above Maota Lake.',
    city: jaipur._id,
    category: heritage._id,
    coordinates: toGeoPoint(26.9855, 75.8513),
    published: true,
    featured: true,
    tags: ['unesco', 'fort'],
    nearbyAttractions: [hawaMahal._id, nahargarh._id],
  });

  const backwaters = await Destination.create({
    ...base,
    name: 'Alappuzha Backwaters',
    shortDescription: 'A network of canals and lagoons.',
    city: kochi._id,
    category: nature._id,
    published: true,
    lesserKnown: true,
  });

  await Promise.all([
    State.recomputeCounts(rajasthan._id),
    State.recomputeCounts(kerala._id),
    City.recomputeCounts(jaipur._id),
    City.recomputeCounts(kochi._id),
    Category.recomputeCounts(heritage._id),
    Category.recomputeCounts(nature._id),
  ]);

  return {
    users: { admin, editor },
    states: { rajasthan, kerala, delhi },
    cities: { jaipur, kochi },
    categories: { heritage, nature, disabled },
    destinations: { amerFort, hawaMahal, nahargarh, backwaters },
  };
}

/** Logs in through the real endpoint and returns the bearer token. */
export async function loginAs(request, app, email, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.token;
}
