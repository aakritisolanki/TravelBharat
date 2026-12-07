import { describe, it, expect } from 'vitest';
import {
  scoreCandidate,
  assessSignificance,
  CATEGORY_THRESHOLD,
} from '../src/import/significance.js';

/**
 * The significance layer decides what stays out of the catalogue, so its
 * failure mode is losing real destinations. These tests pin down that
 * boundary: major sites must always survive, obvious noise must not, and
 * anything uncertain must go to review rather than be dropped.
 */

const religious = (designations = []) => ({ category: 'religious', designations });
const heritage = (designations = []) => ({ category: 'heritage', designations });

describe('scoring signals', () => {
  it('scores a UNESCO listing above everything else', () => {
    const { score } = scoreCandidate(heritage(['World Heritage Site']));
    expect(score).toBeGreaterThanOrEqual(60);
  });

  it('scores an ASI national monument highly but below UNESCO', () => {
    const unesco = scoreCandidate(heritage(['World Heritage Site'])).score;
    const asi = scoreCandidate(heritage(['Monument of National Importance'])).score;
    expect(asi).toBeGreaterThan(0);
    expect(asi).toBeLessThan(unesco);
  });

  it('rewards coverage across many Wikipedia languages', () => {
    const local = scoreCandidate(religious(), { languageCount: 1 }).score;
    const global = scoreCandidate(religious(), { languageCount: 40 }).score;
    expect(global).toBeGreaterThan(local);
  });

  it('caps the language signal so it cannot dominate', () => {
    const many = scoreCandidate(religious(), { languageCount: 60 }).score;
    const absurd = scoreCandidate(religious(), { languageCount: 400 }).score;
    expect(absurd).toBe(many);
  });

  it('gives no points for merely existing', () => {
    const { score, reasons } = scoreCandidate(religious(), { languageCount: 1, imageCount: 1 });
    expect(score).toBe(0);
    expect(reasons).toEqual([]);
  });

  it('explains every point it awards', () => {
    const { reasons } = scoreCandidate(heritage(['World Heritage Site']), { languageCount: 30 });
    expect(reasons.length).toBeGreaterThan(1);
    for (const reason of reasons) expect(reason).toMatch(/\(\+\d+\)/);
  });
});

describe('admission — major destinations must never be excluded', () => {
  const majors = [
    ['UNESCO temple', religious(['World Heritage Site']), { languageCount: 60 }],
    ['ASI-listed temple', religious(['Monument of National Importance']), { languageCount: 25 }],
    ['major pilgrimage site', religious(), { languageCount: 45, articleLength: 30_000 }],
    ['UNESCO fort', heritage(['World Heritage Site']), { languageCount: 50 }],
  ];

  it.each(majors)('retains a %s', (_label, candidate, evidence) => {
    expect(assessSignificance(candidate, evidence).verdict).toBe('retain');
  });

  it('retains a national park with no other signal at all', () => {
    // There is no long tail of spurious national parks, so the wildlife
    // threshold is zero by design.
    expect(assessSignificance({ category: 'wildlife', designations: [] }).verdict).toBe('retain');
  });
});

describe('admission — the long tail is what gets excluded', () => {
  it('excludes a local shrine with a single-language stub and no recognition', () => {
    const result = assessSignificance(religious(), { languageCount: 1, articleLength: 500 });
    expect(result.verdict).toBe('exclude');
  });

  it('sends a near miss to review rather than excluding it', () => {
    // Proxies are imperfect; a genuinely significant place with a thin
    // Wikipedia presence must not be silently dropped.
    const threshold = CATEGORY_THRESHOLD.religious;
    const result = assessSignificance(religious(), {
      languageCount: 1 + Math.ceil((threshold * 0.7) / 2),
    });
    expect(result.verdict).toBe('review');
  });

  it('never returns a verdict outside retain/review/exclude', () => {
    const verdicts = [
      assessSignificance(religious(), {}),
      assessSignificance(heritage(['World Heritage Site']), {}),
      assessSignificance({ category: 'beach', designations: [] }, {}),
    ].map((r) => r.verdict);

    for (const v of verdicts) expect(['retain', 'review', 'exclude']).toContain(v);
  });

  it('always explains an exclusion', () => {
    const result = assessSignificance(religious(), { languageCount: 1 });
    expect(result.why).toBeTruthy();
    expect(result.verdict).toBe('exclude');
  });
});

describe('thresholds target the noise, not the category size', () => {
  it('demands more of religious than of heritage', () => {
    expect(CATEGORY_THRESHOLD.religious).toBeGreaterThan(CATEGORY_THRESHOLD.heritage);
  });

  it('demands nothing of the categories that are already scarce', () => {
    // Adventure and hill-station returned 23 and 29 records nationally.
    // Filtering those further would be perverse.
    expect(CATEGORY_THRESHOLD.adventure).toBe(0);
    expect(CATEGORY_THRESHOLD['hill-station']).toBe(0);
    expect(CATEGORY_THRESHOLD.beach).toBe(0);
  });

  it('is not a cap — any number of qualifying sites can pass', () => {
    // Ten identical UNESCO temples all survive; nothing counts how many have
    // already been admitted.
    const results = Array.from({ length: 10 }, () =>
      assessSignificance(religious(['World Heritage Site']), { languageCount: 50 }),
    );
    expect(results.every((r) => r.verdict === 'retain')).toBe(true);
  });
});
