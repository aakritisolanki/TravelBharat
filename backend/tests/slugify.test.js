import { describe, it, expect } from 'vitest';
import { slugify, slugifyWithFallback, uniqueSlug } from '../src/utils/slugify.js';

describe('slugify', () => {
  it('lowercases and hyphenates a plain name', () => {
    expect(slugify('Amer Fort')).toBe('amer-fort');
  });

  it('folds diacritics to their ASCII base rather than dropping the letter', () => {
    expect(slugify('Bengālūru')).toBe('bengaluru');
    expect(slugify('Alappūzha')).toBe('alappuzha');
  });

  it('removes apostrophes instead of turning them into separators', () => {
    expect(slugify("Humayun's Tomb")).toBe('humayuns-tomb');
    expect(slugify('Humayun’s Tomb')).toBe('humayuns-tomb');
    expect(slugify('Itmad-ud-Daulah’s Tomb')).toBe('itmad-ud-daulahs-tomb');
  });

  it('collapses punctuation and repeated separators', () => {
    expect(slugify('Jantar Mantar, Jaipur')).toBe('jantar-mantar-jaipur');
    expect(slugify('  Lake   Pichola  ')).toBe('lake-pichola');
    expect(slugify('Sam Sand Dunes -- Jaisalmer')).toBe('sam-sand-dunes-jaisalmer');
  });

  it('handles long real-world names', () => {
    expect(slugify('Chhatrapati Shivaji Maharaj Terminus')).toBe(
      'chhatrapati-shivaji-maharaj-terminus',
    );
  });

  it('returns an empty string for input with no Latin characters', () => {
    expect(slugify('आगरा')).toBe('');
    expect(slugify('!!!')).toBe('');
  });

  it('is null-safe', () => {
    expect(slugify(null)).toBe('');
    expect(slugify(undefined)).toBe('');
  });

  it('is idempotent — slugifying a slug returns the same slug', () => {
    const once = slugify('Basilica of Bom Jesus');
    expect(slugify(once)).toBe(once);
  });
});

describe('slugifyWithFallback', () => {
  it('uses the fallback when the name yields no slug', () => {
    expect(slugifyWithFallback('आगरा', 'Agra')).toBe('agra');
  });

  it('prefers the name when it yields a slug', () => {
    expect(slugifyWithFallback('Agra Fort', 'Agra')).toBe('agra-fort');
  });
});

describe('uniqueSlug', () => {
  it('returns the base slug when it is free', async () => {
    const taken = new Set();
    expect(await uniqueSlug('city-palace', async (s) => taken.has(s))).toBe('city-palace');
  });

  it('appends an incrementing suffix past collisions', async () => {
    const taken = new Set(['city-palace', 'city-palace-2']);
    expect(await uniqueSlug('city-palace', async (s) => taken.has(s))).toBe('city-palace-3');
  });

  it('throws rather than looping forever when no slug is available', async () => {
    await expect(uniqueSlug('x', async () => true, 3)).rejects.toThrow(/unique slug/i);
  });
});
