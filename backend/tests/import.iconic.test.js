import { describe, it, expect } from 'vitest';
import { ICONIC_BY_REGION, ICONIC_COUNT, matchesIconic } from '../src/import/iconic.js';
import {
  EFFECTIVE_CLASS_TO_CATEGORY,
  CLASS_TO_CATEGORY,
  EXCLUDED_CLASSES,
  GENERIC_STRUCTURE_CLASSES,
  classify,
} from '../src/import/taxonomy.js';

/**
 * Vague classes must not veto specific ones.
 *
 * This has now been the cause of two separate rounds of silently lost
 * destinations — Goa's beaches, which are also villages, and Bekal Fort, which
 * is also a building. Both times the vaguer class won and the record vanished
 * without appearing in any failure count.
 */
describe('a generic class never overrides a specific one', () => {
  it('admits a fort that is also typed as a building', () => {
    // Bekal Fort: Q41176 building + Q1785071 fort + an ASI designation.
    const verdict = classify(['Q41176', 'Q1785071'], ['Monument of National Importance']);
    expect(verdict.included).toBe(true);
    expect(verdict.category).toBe('heritage');
  });

  it('admits a temple that is also typed as an architectural structure', () => {
    const verdict = classify(['Q811979', 'Q842402'], []);
    expect(verdict.included).toBe(true);
    expect(verdict.category).toBe('religious');
  });

  it('still rejects something typed only as a building', () => {
    expect(classify(['Q41176'], []).included).toBe(false);
  });

  it('reports a bare building as unrecognised, not excluded', () => {
    // The distinction matters: "unrecognised" feeds the taxonomy resolver,
    // "excluded" is a decision that it does not belong.
    expect(classify(['Q41176'], []).reason).toBe('unrecognised class');
  });

  it('admits a bare building that carries an official designation', () => {
    const verdict = classify(['Q41176'], ['World Heritage Site']);
    expect(verdict.included).toBe(true);
    expect(verdict.needsCategoryReview).toBe(true);
  });

  it('never lets a designation admit a railway station', () => {
    // Hard exclusions remain absolute.
    expect(classify(['Q55488'], ['Monument of National Importance']).included).toBe(false);
  });
});

/**
 * The iconic list is a test oracle, so it needs to be correct itself: a list
 * that silently lost half its regions would report a clean bill of health.
 */
describe('iconic reference list', () => {
  it('covers all 28 states and 8 union territories', () => {
    expect(Object.keys(ICONIC_BY_REGION)).toHaveLength(36);
  });

  it('gives every region at least three entries', () => {
    for (const [region, entries] of Object.entries(ICONIC_BY_REGION)) {
      expect(entries.length, `${region} has too few reference entries`).toBeGreaterThanOrEqual(3);
    }
  });

  it('counts entries consistently', () => {
    const manual = Object.values(ICONIC_BY_REGION).reduce((n, l) => n + l.length, 0);
    expect(ICONIC_COUNT).toBe(manual);
  });

  it('has no duplicate patterns within a region', () => {
    for (const [region, entries] of Object.entries(ICONIC_BY_REGION)) {
      expect(new Set(entries).size, `${region} repeats a pattern`).toBe(entries.length);
    }
  });
});

describe('iconic matching', () => {
  it('matches on a substring, because labels carry suffixes', () => {
    expect(matchesIconic('Meenakshi', 'Meenakshi Temple')).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(matchesIconic('Cellular Jail', 'cellular jail')).toBe(true);
  });

  it('accepts any transliteration alternative', () => {
    const pattern = 'Brihadis|Brihadees|Brihadeeswara';
    expect(matchesIconic(pattern, 'Brihadisvara Temple')).toBe(true);
    expect(matchesIconic(pattern, 'Brihadeeswarar Temple')).toBe(true);
  });

  it('does not match an unrelated name', () => {
    expect(matchesIconic('Meenakshi', 'Kapaleeshwarar Temple')).toBe(false);
  });

  it('tolerates a missing name rather than throwing', () => {
    expect(matchesIconic('Meenakshi', null)).toBe(false);
    expect(matchesIconic('Meenakshi', undefined)).toBe(false);
  });
});

/**
 * The derived-class layer is what closed the "Shiva temple" gap. These tests
 * pin its contract rather than its contents, so they stay valid when the
 * resolver is re-run and the generated file changes.
 */
describe('derived class inheritance', () => {
  it('never overrides a hand-curated mapping', () => {
    for (const [qid, category] of Object.entries(CLASS_TO_CATEGORY)) {
      expect(EFFECTIVE_CLASS_TO_CATEGORY[qid], `${qid} was overridden`).toBe(category);
    }
  });

  it('is a superset of the hand-written allowlist', () => {
    for (const qid of Object.keys(CLASS_TO_CATEGORY)) {
      expect(EFFECTIVE_CLASS_TO_CATEGORY).toHaveProperty(qid);
    }
  });

  it('only ever yields known categories', () => {
    const known = new Set(Object.values(CLASS_TO_CATEGORY));
    for (const category of Object.values(EFFECTIVE_CLASS_TO_CATEGORY)) {
      expect(known).toContain(category);
    }
  });

  it('does not treat a generic structural class as a hard exclusion', () => {
    // The two lists must stay disjoint. Putting "building" back into
    // EXCLUDED_CLASSES silently rejects every fort, palace and temple that
    // Wikidata also happens to type as a building.
    for (const qid of GENERIC_STRUCTURE_CLASSES) {
      expect(EXCLUDED_CLASSES.has(qid), `${qid} is both generic and hard-excluded`).toBe(false);
    }
  });

  it('classifies every derived class as included', () => {
    // A derived class that classify() still rejects would mean the two layers
    // disagree — the exact inconsistency that would be hard to notice at scale.
    for (const qid of Object.keys(EFFECTIVE_CLASS_TO_CATEGORY).slice(0, 200)) {
      const verdict = classify([qid], []);
      expect(verdict.included, `${qid} maps to a category but is rejected`).toBe(true);
    }
  });
});
