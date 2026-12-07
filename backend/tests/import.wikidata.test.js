import { describe, it, expect } from 'vitest';
import { candidatesQuery, EXPECTED_REGIONS } from '../src/import/sources/wikidata.js';

/**
 * Regression guard for the truncation bug.
 *
 * Discovery used a bare `LIMIT 1500` on an unordered result. SPARQL's LIMIT
 * counts ROWS, and an item with three types and two designations occupies six
 * of them; without ORDER BY the subset returned is arbitrary. Every large
 * region silently lost most of its content, and twelve major Tamil Nadu temples
 * — Meenakshi, the Shore Temple, Srirangam among them — were never discovered
 * at all. The failure was invisible: the run reported success and a plausible
 * count.
 *
 * These tests assert the three properties that make paging correct, because
 * losing any one of them reintroduces the same silent data loss.
 */
describe('candidate query paging', () => {
  const query = candidatesQuery('Q1445', 2000, 4000);

  it('orders deterministically, so OFFSET means the same thing between pages', () => {
    expect(query).toMatch(/ORDER BY/i);
  });

  it('orders by the item first, not by an optional field', () => {
    // Ordering by a field that can be absent gives an unstable sort, which
    // makes paging skip and repeat rows.
    expect(query).toMatch(/ORDER BY\s+\?item/i);
  });

  it('carries the offset, so later pages are actually reachable', () => {
    expect(query).toMatch(/OFFSET\s+4000/);
  });

  it('applies the limit it was given', () => {
    expect(query).toMatch(/LIMIT\s+2000/);
  });

  it('places LIMIT and OFFSET after ORDER BY', () => {
    expect(query.indexOf('ORDER BY')).toBeLessThan(query.indexOf('LIMIT'));
    expect(query.indexOf('LIMIT')).toBeLessThan(query.indexOf('OFFSET'));
  });

  it('still requires coordinates, an image and an English article', () => {
    expect(query).toContain('wdt:P625');
    expect(query).toContain('wdt:P18');
    expect(query).toContain('en.wikipedia.org');
  });

  it('requests sitelinks, which the significance scorer depends on', () => {
    expect(query).toContain('wikibase:sitelinks');
  });

  it('scopes to the area it was asked for', () => {
    expect(query).toContain('wd:Q1445');
  });
});

describe('region count', () => {
  it('expects all 28 states and 8 union territories', () => {
    expect(EXPECTED_REGIONS).toBe(36);
  });
});
