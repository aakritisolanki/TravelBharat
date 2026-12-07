import { describe, it, expect } from 'vitest';
import {
  classify,
  CLASS_TO_CATEGORY,
  EXCLUDED_CLASSES,
  SETTLEMENT_CLASSES,
  STRONG_TOURISM_CLASSES,
  CATEGORY_PRECEDENCE,
  REQUIRED_CATEGORIES,
  deriveTags,
} from '../src/import/taxonomy.js';

/**
 * The taxonomy is the entire difference between "a curated tourism catalogue"
 * and "16,000 Wikidata rows including every village and railway station".
 * These tests pin down that boundary.
 */

describe('exclusion of non-destinations', () => {
  const noise = [
    ['village in India', 'Q56436498'],
    ['human settlement', 'Q486972'],
    ['railway station', 'Q55488'],
    ['metro station', 'Q928830'],
    ['district of India', 'Q1149652'],
    ['school', 'Q3914'],
    ['university', 'Q3918'],
    ['hospital', 'Q16917'],
    ['airport', 'Q1248784'],
    ['road', 'Q34442'],
    ['assembly constituency', 'Q54375514'],
    ['hotel', 'Q27686'],
    ['shopping center', 'Q11315'],
    ['stadium', 'Q483110'],
    ['river', 'Q4022'],
    ['generic building', 'Q41176'],
  ];

  it.each(noise)('rejects %s', (_label, qid) => {
    expect(classify([qid]).included).toBe(false);
  });

  it('rejects a settlement whose only tourism signal is weak', () => {
    // A village that happens to sit inside a "protected area" is still a
    // village. This is what keeps 1,747 Indian villages out of the import.
    const result = classify(['Q56436498', 'Q473972']);
    expect(result.included).toBe(false);
    expect(result.reason).toMatch(/settlement/);
  });

  it('rejects a station named after a monument', () => {
    // Hard exclusions win outright, whatever else the item is.
    expect(classify(['Q55488', 'Q1785071']).included).toBe(false);
  });

  it('rejects a hamlet and an administrative taluk', () => {
    expect(classify(['Q5084']).included).toBe(false);
    expect(classify(['Q122987717']).included).toBe(false);
  });
});

describe('settlements that ARE destinations', () => {
  // A blanket settlement rule removed Goa's beaches: Calangute is a village
  // and a beach at the same time. A strong tourism class has to win.
  it('keeps a village that is also a beach', () => {
    const result = classify(['Q56436498', 'Q40080']);
    expect(result.included).toBe(true);
    expect(result.category).toBe('beach');
  });

  it('keeps a town that is also a World Heritage archaeological site', () => {
    const result = classify(['Q3957', 'Q839954']);
    expect(result.included).toBe(true);
    expect(result.category).toBe('heritage');
  });

  it('keeps a settlement that is also a hill station', () => {
    expect(classify(['Q486972', 'Q2393184']).category).toBe('hill-station');
  });

  it('still rejects a settlement carrying only a weak nature class', () => {
    // "hill" and "park" are not strong enough to promote a village.
    expect(classify(['Q56436498', 'Q54050']).included).toBe(false);
    expect(classify(['Q486972', 'Q22698']).included).toBe(false);
  });
});

describe('inclusion of genuine destinations', () => {
  const destinations = [
    ['Hindu temple', 'Q842402', 'religious'],
    ['mosque', 'Q32815', 'religious'],
    ['gurdwara', 'Q337986', 'religious'],
    ['cathedral', 'Q2977', 'religious'],
    ['basilica', 'Q163687', 'religious'],
    ['Tibetan Buddhist monastery', 'Q54074585', 'religious'],
    ['fort', 'Q1785071', 'heritage'],
    ['palace', 'Q16560', 'heritage'],
    ['archaeological site', 'Q839954', 'heritage'],
    ['stepwell', 'Q1473950', 'heritage'],
    ['mausoleum', 'Q162875', 'heritage'],
    ['museum', 'Q33506', 'museum'],
    ['national park', 'Q46169', 'wildlife'],
    ['wildlife refuge', 'Q1377575', 'wildlife'],
    ['waterfall', 'Q34038', 'nature'],
    ['lake', 'Q23397', 'nature'],
    ['cave', 'Q35509', 'nature'],
    ['mountain', 'Q8502', 'nature'],
    ['beach', 'Q40080', 'beach'],
    ['island', 'Q23442', 'beach'],
    ['hill station', 'Q2393184', 'hill-station'],
    ['mountain pass', 'Q133056', 'adventure'],
  ];

  it.each(destinations)('classifies %s as %s', (_label, qid, expected) => {
    const result = classify([qid]);
    expect(result.included).toBe(true);
    expect(result.category).toBe(expected);
  });

  it('includes the classes a guessed allowlist would have missed', () => {
    // Real regressions from the first attempt: "cathedral" and "basilica" are
    // not "church building", and the gurdwara class is Q337986 not Q1128397.
    expect(classify(['Q2977']).included).toBe(true);
    expect(classify(['Q163687']).included).toBe(true);
    expect(classify(['Q337986']).category).toBe('religious');
    expect(CLASS_TO_CATEGORY.Q1128397).toBeUndefined();
  });
});

describe('precedence when an item has several tourism classes', () => {
  it('prefers the more specific category', () => {
    // A national park that is also a protected area and a mountain range.
    expect(classify(['Q46169', 'Q473972', 'Q46831']).category).toBe('wildlife');
    // An island with a beach.
    expect(classify(['Q23442', 'Q40080']).category).toBe('beach');
    // A temple that is also an archaeological site stays religious.
    expect(classify(['Q842402', 'Q839954']).category).toBe('religious');
  });

  it('flags multi-category items so a reviewer can check the call', () => {
    const result = classify(['Q842402', 'Q839954']);
    expect(result.ambiguous).toEqual(expect.arrayContaining(['religious', 'heritage']));
  });

  it('does not flag a single-category item', () => {
    expect(classify(['Q1785071']).ambiguous).toBeUndefined();
  });

  it('falls back to nature only when nothing more specific applies', () => {
    expect(classify(['Q8502']).category).toBe('nature');
    expect(CATEGORY_PRECEDENCE[CATEGORY_PRECEDENCE.length - 1]).toBe('nature');
  });
});

describe('official designation overrides a useless class', () => {
  // Found by the iconic sanity check: Sanchi Stupa is typed only as
  // "compound" (Q5156823) yet carries UNESCO and ASI designations. Classifying
  // on P31 alone dropped a World Heritage Site.
  it('admits a UNESCO site whose class means nothing', () => {
    const result = classify(['Q5156823'], ['World Heritage Site']);
    expect(result.included).toBe(true);
    expect(result.viaDesignation).toBe(true);
  });

  it('admits an ASI Monument of National Importance on the same basis', () => {
    expect(classify(['Q5156823'], ['Monument of National Importance']).included).toBe(true);
  });

  it('flags a designation-admitted record for category review', () => {
    // The category is a default, not a judgement, so a human must confirm it.
    const result = classify(['Q5156823'], ['World Heritage Site']);
    expect(result.needsCategoryReview).toBe(true);
  });

  it('still rejects a designated item that is hard-excluded', () => {
    // A listed railway station is still a railway station.
    expect(classify(['Q55488'], ['Monument of National Importance']).included).toBe(false);
  });

  it('promotes a designated settlement that has no strong tourism class', () => {
    expect(classify(['Q3957'], ['World Heritage Site']).included).toBe(true);
  });

  it('does not admit an undesignated item with a useless class', () => {
    expect(classify(['Q5156823']).included).toBe(false);
  });
});

describe('classes recovered by the iconic sanity check', () => {
  const recovered = [
    ['triumphal arch — Gateway of India', 'Q143912', 'heritage'],
    ['temple complex — Khajuraho', 'Q58621988', 'heritage'],
    ['defunct prison — Cellular Jail', 'Q113150763', 'heritage'],
    ['prison museum — Cellular Jail', 'Q10500763', 'museum'],
    ['sun temple — Konark', 'Q1922704', 'religious'],
    ['nature reserve — Gir', 'Q179049', 'wildlife'],
    ['biosphere reserve — Valley of Flowers', 'Q158454', 'wildlife'],
  ];

  it.each(recovered)('includes %s', (_label, qid, expected) => {
    const result = classify([qid]);
    expect(result.included).toBe(true);
    expect(result.category).toBe(expected);
  });
});

describe('reporting', () => {
  it('separates an unrecognised class from a deliberately excluded one', () => {
    // "Unrecognised" is a signal the allowlist may need widening; "excluded"
    // is a decision already taken. Conflating them hides real gaps.
    expect(classify(['Q99999999']).reason).toBe('unrecognised class');
    expect(classify(['Q55488']).reason).toMatch(/excluded type/);
    expect(classify(['Q56436498']).reason).toBe('excluded class');
  });

  it('reports unrecognised qids so the allowlist can be reviewed', () => {
    expect(classify(['Q99999999']).unrecognised).toEqual(['Q99999999']);
  });

  it('handles an item with no classes at all', () => {
    expect(classify([]).included).toBe(false);
    expect(classify(undefined).included).toBe(false);
  });
});

describe('taxonomy integrity', () => {
  it('never maps a class to both included and hard-excluded', () => {
    const overlap = Object.keys(CLASS_TO_CATEGORY).filter((q) => EXCLUDED_CLASSES.has(q));
    expect(overlap).toEqual([]);
  });

  it('every strong tourism class is also a mapped category', () => {
    // A strong class that maps to nothing would promote a settlement and then
    // fail to categorise it.
    const unmapped = [...STRONG_TOURISM_CLASSES].filter((q) => !CLASS_TO_CATEGORY[q]);
    expect(unmapped).toEqual([]);
  });

  it('no class is both a settlement and a hard exclusion', () => {
    const overlap = [...SETTLEMENT_CLASSES].filter((q) => EXCLUDED_CLASSES.has(q));
    expect(overlap).toEqual([]);
  });

  it('only emits categories that are declared for seeding', () => {
    const declared = new Set(REQUIRED_CATEGORIES.map((c) => c.slug));
    const emitted = new Set(Object.values(CLASS_TO_CATEGORY));
    expect([...emitted].filter((c) => !declared.has(c))).toEqual([]);
  });

  it('has a precedence entry for every category it can emit', () => {
    const emitted = new Set(Object.values(CLASS_TO_CATEGORY));
    expect([...emitted].filter((c) => !CATEGORY_PRECEDENCE.includes(c))).toEqual([]);
  });

  it('keeps the taxonomy small enough to stay manageable', () => {
    // The brief asks for a controlled vocabulary, not dozens of overlapping
    // categories.
    expect(REQUIRED_CATEGORIES.length).toBeLessThanOrEqual(10);
  });
});

describe('tags carry the concepts dropped as categories', () => {
  it('tags a fort with architecture and history, not a Cultural category', () => {
    const tags = deriveTags(['Q1785071']);
    expect(tags).toEqual(expect.arrayContaining(['fort', 'architecture', 'historical']));
  });

  it('tags a temple as architecture, cultural and spiritual', () => {
    const tags = deriveTags(['Q842402']);
    expect(tags).toEqual(expect.arrayContaining(['temple', 'architecture', 'cultural', 'spiritual']));
  });

  it('adds tags from an official heritage designation', () => {
    const tags = deriveTags(['Q839954'], ['UNESCO World Heritage Site']);
    expect(tags).toEqual(expect.arrayContaining(['unesco', 'world-heritage']));
  });

  it('recognises an ASI monument designation', () => {
    const tags = deriveTags(['Q1785071'], ['Monument of National Importance']);
    expect(tags).toEqual(expect.arrayContaining(['asi', 'national-monument']));
  });

  it('returns a sorted, duplicate-free list', () => {
    const tags = deriveTags(['Q1785071', 'Q57831']);
    expect(tags).toEqual([...new Set(tags)].sort());
  });

  it('returns an empty list rather than inventing tags', () => {
    expect(deriveTags([])).toEqual([]);
    expect(deriveTags(['Q99999999'])).toEqual([]);
  });
});
