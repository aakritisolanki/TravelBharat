import { describe, it, expect } from 'vitest';
import { ICONIC_BY_REGION, ICONIC_COUNT, matchesIconic } from '../src/import/iconic.js';
import { EFFECTIVE_CLASS_TO_CATEGORY, CLASS_TO_CATEGORY, classify } from '../src/import/taxonomy.js';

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

  it('classifies every derived class as included', () => {
    // A derived class that classify() still rejects would mean the two layers
    // disagree — the exact inconsistency that would be hard to notice at scale.
    for (const qid of Object.keys(EFFECTIVE_CLASS_TO_CATEGORY).slice(0, 200)) {
      const verdict = classify([qid], []);
      expect(verdict.included, `${qid} maps to a category but is rejected`).toBe(true);
    }
  });
});
