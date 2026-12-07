import { describe, it, expect } from 'vitest';
import {
  classify,
  CLASS_TO_CATEGORY,
  EXCLUDED_CLASSES,
  CATEGORY_PRECEDENCE,
  REQUIRED_CATEGORIES,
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

  it('rejects a settlement even when it also carries a tourism class', () => {
    // A village that contains a temple is still a village, not a destination.
    // This single rule is what keeps 1,747 Indian villages out of the import.
    const result = classify(['Q56436498', 'Q842402']);
    expect(result.included).toBe(false);
    expect(result.reason).toMatch(/excluded type/);
  });

  it('rejects a station named after a monument', () => {
    expect(classify(['Q55488', 'Q1785071']).included).toBe(false);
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

describe('reporting', () => {
  it('separates an unrecognised class from a deliberately excluded one', () => {
    // "Unrecognised" is a signal the allowlist may need widening; "excluded"
    // is a decision already taken. Conflating them hides real gaps.
    expect(classify(['Q99999999']).reason).toBe('unrecognised class');
    expect(classify(['Q55488']).reason).toBe('excluded class');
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
  it('never maps a class to both included and excluded', () => {
    const overlap = Object.keys(CLASS_TO_CATEGORY).filter((q) => EXCLUDED_CLASSES.has(q));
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
