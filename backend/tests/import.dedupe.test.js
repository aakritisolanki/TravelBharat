import { describe, it, expect } from 'vitest';
import {
  comparisonKey,
  distanceMetres,
  parsePoint,
  isPlausibleIndianCoordinate,
  stripDisambiguator,
  cleanText,
} from '../src/import/normalize.js';
import { compareRecords, partitionCandidates, MatchConfidence } from '../src/import/dedupe.js';

/**
 * These test the judgement calls in the import pipeline, which is where the
 * damage would be done: a too-eager matcher silently drops real destinations,
 * and a too-lax one fills the catalogue with duplicates.
 */

describe('comparisonKey', () => {
  it('folds the romanisation differences the rules actually implement', () => {
    // Doubled vowels, sibilant and semivowel choices, and doubled consonants
    // are systematic across Indian romanisation schemes.
    expect(comparisonKey('Taaj Mahal')).toBe(comparisonKey('Taj Mahall'));
    expect(comparisonKey('Kashi Vishwanath')).toBe(comparisonKey('Kasi Viswanath'));
    expect(comparisonKey('Vittala')).toBe(comparisonKey('Wittala'));
    expect(comparisonKey('Mirza Tomb')).toBe(comparisonKey('Mirja Tomb'));
  });

  it('does NOT pretend to fold inserted or elided vowels', () => {
    // "Amber"/"Amer" and "Qutb"/"Qutub" differ by a consonant or vowel that is
    // present in one spelling and absent in the other. That is not a
    // systematic pattern, and a bespoke rule for it would merge unrelated
    // names — so these are left to edit-distance review instead.
    expect(comparisonKey('Amber Fort')).not.toBe(comparisonKey('Amer Fort'));
    expect(comparisonKey('Qutb Minar')).not.toBe(comparisonKey('Qutub Minar'));
  });

  it('still catches those elided-vowel variants downstream, via review', () => {
    const near = compareRecords(
      { name: 'Qutb Minar', coordinates: { latitude: 28.5245, longitude: 77.1855 } },
      { name: 'Qutub Minar', coordinates: { latitude: 28.5246, longitude: 77.1856 } },
    );
    expect(near.confidence).toBe(MatchConfidence.REVIEW);
  });

  it('ignores punctuation, case and diacritics', () => {
    expect(comparisonKey('Humayun’s Tomb')).toBe(comparisonKey("Humayun's Tomb"));
    expect(comparisonKey('Bengalūru Palace')).toBe(comparisonKey('Bengaluru palace'));
  });

  it('ignores generic type words that sources use inconsistently', () => {
    // One source says "Mehrangarh", another "Mehrangarh Fort".
    expect(comparisonKey('Mehrangarh')).toBe(comparisonKey('Mehrangarh Fort'));
    expect(comparisonKey('Meenakshi Amman Temple')).toBe(comparisonKey('Meenakshi Amman Mandir'));
  });

  it('is order-insensitive, since sources reorder qualifiers', () => {
    expect(comparisonKey('Temple of Virupaksha')).toBe(comparisonKey('Virupaksha Temple'));
  });

  it('does not collapse to nothing when the name IS a type word', () => {
    // "Red Fort" must not reduce to an empty key just because "fort" is noise.
    expect(comparisonKey('Red Fort')).toBe('red');
    expect(comparisonKey('Red Fort')).not.toBe(comparisonKey('Agra Fort'));
  });

  it('keeps genuinely different places apart', () => {
    expect(comparisonKey('Amer Fort')).not.toBe(comparisonKey('Agra Fort'));
    expect(comparisonKey('Jagdish Temple')).not.toBe(comparisonKey('Lotus Temple'));
  });
});

describe('coordinate handling', () => {
  it('parses a Wikidata Point literal as (lat, lon), not (lon, lat)', () => {
    // Getting this backwards silently relocates every destination.
    expect(parsePoint('Point(75.8513 26.9855)')).toEqual({
      latitude: 26.9855,
      longitude: 75.8513,
    });
  });

  it('returns null for anything unparseable rather than a partial value', () => {
    expect(parsePoint('')).toBeNull();
    expect(parsePoint('somewhere')).toBeNull();
    expect(parsePoint(null)).toBeNull();
  });

  it('rejects coordinates outside India, including swapped axes', () => {
    expect(isPlausibleIndianCoordinate({ latitude: 26.98, longitude: 75.85 })).toBe(true);
    // Lakshadweep and the Andamans must still pass.
    expect(isPlausibleIndianCoordinate({ latitude: 10.56, longitude: 72.64 })).toBe(true);
    expect(isPlausibleIndianCoordinate({ latitude: 11.62, longitude: 92.73 })).toBe(true);

    // Axes swapped — a real failure mode in crowd-sourced data.
    expect(isPlausibleIndianCoordinate({ latitude: 75.85, longitude: 26.98 })).toBe(false);
    // Sign flipped.
    expect(isPlausibleIndianCoordinate({ latitude: -26.98, longitude: 75.85 })).toBe(false);
    expect(isPlausibleIndianCoordinate(null)).toBe(false);
  });

  it('measures distance sensibly', () => {
    const amer = { latitude: 26.9855, longitude: 75.8513 };
    const hawa = { latitude: 26.9239, longitude: 75.8267 };
    const metres = distanceMetres(amer, hawa);
    expect(metres).toBeGreaterThan(6000);
    expect(metres).toBeLessThan(9000);
  });
});

describe('compareRecords', () => {
  const amer = {
    name: 'Amer Fort',
    externalIds: { wikidata: 'Q1064511' },
    coordinates: { latitude: 26.9855, longitude: 75.8513 },
  };

  it('treats an identical Wikidata id as certain', () => {
    const result = compareRecords({ ...amer, name: 'Amber Palace' }, amer);
    expect(result.confidence).toBe(MatchConfidence.EXACT);
  });

  it('treats an identical name at the same spot as a high-confidence duplicate', () => {
    const result = compareRecords(
      {
        name: 'Amer Fort',
        externalIds: { wikidata: 'Q999999' },
        coordinates: { latitude: 26.9857, longitude: 75.8515 },
      },
      amer,
    );
    expect(result.confidence).toBe(MatchConfidence.HIGH);
  });

  it('raises a near-miss spelling at the same spot for review, but does not merge it', () => {
    // "Amber Fort" vs "Amer Fort": almost certainly the same place, but the
    // pipeline must not decide that on its own.
    const result = compareRecords(
      {
        name: 'Amber Fort',
        externalIds: { wikidata: 'Q999999' },
        coordinates: { latitude: 26.9857, longitude: 75.8515 },
      },
      amer,
    );
    expect(result.confidence).toBe(MatchConfidence.REVIEW);
  });

  it('does NOT merge same-named places in different cities', () => {
    // Many Indian cities have a Jagdish Temple. Merging them would delete
    // legitimate destinations.
    const udaipur = {
      name: 'Jagdish Temple',
      coordinates: { latitude: 24.5793, longitude: 73.6836 },
    };
    const elsewhere = {
      name: 'Jagdish Temple',
      coordinates: { latitude: 26.9124, longitude: 70.9124 },
    };
    expect(compareRecords(udaipur, elsewhere).confidence).toBe(MatchConfidence.NONE);
  });

  it('flags rather than decides when coordinates are missing', () => {
    const result = compareRecords({ name: 'Amer Fort' }, { name: 'Amber Fort' });
    expect(result.confidence).toBe(MatchConfidence.REVIEW);
  });

  it('flags genuinely different names at the same location for review', () => {
    // Typically the monument entity vs an adjacent feature or the locality.
    const result = compareRecords(
      { name: 'Maota Lake', coordinates: { latitude: 26.9855, longitude: 75.8513 } },
      amer,
    );
    expect(result.confidence).toBe(MatchConfidence.REVIEW);
  });

  it('treats a bare place name and its monument name as the same place', () => {
    // "Amer" and "Amer Fort" at one spot: "fort" is a noise word, so the keys
    // match and colocation confirms it.
    const result = compareRecords(
      { name: 'Amer', coordinates: { latitude: 26.9855, longitude: 75.8513 } },
      amer,
    );
    expect(result.confidence).toBe(MatchConfidence.HIGH);
  });
});

describe('partitionCandidates', () => {
  const existing = [
    {
      name: 'Amer Fort',
      externalIds: { wikidata: 'Q1064511' },
      coordinates: { latitude: 26.9855, longitude: 75.8513 },
    },
    {
      name: 'Hawa Mahal',
      externalIds: { wikidata: 'Q1585433' },
      coordinates: { latitude: 26.9239, longitude: 75.8267 },
    },
  ];

  it('routes a spelling variant WITH a matching id to enrichment, not import', () => {
    // This is why the existing 62 need their Wikidata ids backfilled: with the
    // id present the match is certain, and no fuzzy judgement is involved.
    const { newRecords, enrich } = partitionCandidates(
      [
        {
          name: 'Amber Fort',
          externalIds: { wikidata: 'Q1064511' },
          coordinates: { latitude: 26.9855, longitude: 75.8513 },
        },
      ],
      existing,
    );

    expect(newRecords).toHaveLength(0);
    expect(enrich).toHaveLength(1);
    expect(enrich[0].existing.name).toBe('Amer Fort');
  });

  it('routes a spelling variant WITHOUT an id to review rather than importing a duplicate', () => {
    const { newRecords, review } = partitionCandidates(
      [
        {
          name: 'Amber Fort',
          externalIds: { wikidata: 'Q999999' },
          coordinates: { latitude: 26.9855, longitude: 75.8513 },
        },
      ],
      existing,
    );

    expect(newRecords).toHaveLength(0);
    expect(review).toHaveLength(1);
  });

  it('imports a genuinely new destination', () => {
    const { newRecords } = partitionCandidates(
      [
        {
          name: 'Nahargarh Fort',
          externalIds: { wikidata: 'Q2916118' },
          coordinates: { latitude: 26.9374, longitude: 75.8153 },
        },
      ],
      existing,
    );
    expect(newRecords).toHaveLength(1);
  });

  it('collapses the same entity appearing twice in one batch, and reports it', () => {
    // Happens across region boundaries: a site near a border is returned by
    // both regions' queries.
    const duplicate = {
      name: 'Nahargarh Fort',
      externalIds: { wikidata: 'Q2916118' },
      coordinates: { latitude: 26.9374, longitude: 75.8153 },
    };
    const { newRecords, collapsed } = partitionCandidates([duplicate, { ...duplicate }], existing);
    expect(newRecords).toHaveLength(1);
    expect(collapsed).toHaveLength(1);
  });

  it('never silently discards a candidate — the output always reconciles', () => {
    const candidates = [
      { name: 'Amber Fort', externalIds: { wikidata: 'Q1064511' }, coordinates: existing[0].coordinates },
      { name: 'Nahargarh Fort', externalIds: { wikidata: 'Q2916118' }, coordinates: { latitude: 26.9374, longitude: 75.8153 } },
      { name: 'Nahargarh Fort', externalIds: { wikidata: 'Q2916118' }, coordinates: { latitude: 26.9374, longitude: 75.8153 } },
      { name: 'Hawa Mahal' }, // no coordinates -> review
    ];

    const { newRecords, enrich, review, collapsed } = partitionCandidates(candidates, existing);
    expect(newRecords.length + enrich.length + review.length + collapsed.length).toBe(
      candidates.length,
    );
  });
});

describe('text helpers', () => {
  it('strips a trailing disambiguator', () => {
    expect(stripDisambiguator('Vittala Temple (Hampi)')).toBe('Vittala Temple');
    expect(stripDisambiguator('Red Fort')).toBe('Red Fort');
  });

  it('collapses whitespace and truncates on a boundary', () => {
    expect(cleanText('  a   b  ')).toBe('a b');
    expect(cleanText('', 10)).toBeNull();
    expect(cleanText(null)).toBeNull();
    expect(cleanText('x'.repeat(50), 10)).toHaveLength(10);
  });
});
