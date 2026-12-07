import { describe, it, expect } from 'vitest';
import { commonsTitleFromUrl, cleanImageUrl, dedupeImages } from '../src/import/images.js';

/**
 * Getting the Commons file title wrong means the licence lookup misses, the
 * image is marked unusable, and a perfectly good photograph is dropped. The
 * URLs arrive in three different shapes depending on whether they came from
 * Wikidata's P18 or from the Wikipedia article API, so each shape is pinned.
 */
describe('commonsTitleFromUrl', () => {
  it('reads a Wikidata Special:FilePath URL', () => {
    expect(
      commonsTitleFromUrl('http://commons.wikimedia.org/wiki/Special:FilePath/Meenakshi%20Temple.jpg'),
    ).toBe('File:Meenakshi Temple.jpg');
  });

  it('converts underscores to spaces, as the API expects', () => {
    expect(
      commonsTitleFromUrl('http://commons.wikimedia.org/wiki/Special:FilePath/Shore_Temple.jpg'),
    ).toBe('File:Shore Temple.jpg');
  });

  it('reads a direct upload.wikimedia.org URL', () => {
    expect(
      commonsTitleFromUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg'),
    ).toBe('File:Hampi.jpg');
  });

  it('takes the original filename from a thumbnail URL, not the resized copy', () => {
    // The last segment of a /thumb/ URL is "800px-Hampi.jpg", which is not a
    // file that exists on Commons.
    expect(
      commonsTitleFromUrl(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Hampi.jpg/800px-Hampi.jpg',
      ),
    ).toBe('File:Hampi.jpg');
  });

  it('handles a percent-encoded comma in the filename', () => {
    expect(
      commonsTitleFromUrl(
        'http://commons.wikimedia.org/wiki/Special:FilePath/Kailasanathar%20Temple%2C%20Kanchipuram.jpg',
      ),
    ).toBe('File:Kailasanathar Temple, Kanchipuram.jpg');
  });

  it('returns null rather than throwing on a missing or unusable URL', () => {
    expect(commonsTitleFromUrl(null)).toBeNull();
    expect(commonsTitleFromUrl(undefined)).toBeNull();
    expect(commonsTitleFromUrl('https://example.com/photo.jpg')).toBeNull();
  });

  it('survives a malformed percent-escape instead of crashing the run', () => {
    // decodeURIComponent throws on a lone '%'; one bad record must not abort
    // resolution for the other two thousand.
    expect(() => commonsTitleFromUrl('https://upload.wikimedia.org/x/100%.jpg')).not.toThrow();
  });
});

describe('cleanImageUrl', () => {
  it('strips the tracking parameters the Wikipedia API appends', () => {
    // Storing these would put another organisation's campaign analytics in our
    // database and emit them from our pages.
    expect(
      cleanImageUrl(
        'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg?utm_source=en.wikipedia.org&utm_campaign=api',
      ),
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg');
  });

  it('leaves a clean URL alone', () => {
    const url = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg';
    expect(cleanImageUrl(url)).toBe(url);
  });

  it('upgrades a Wikimedia http URL to https', () => {
    // Wikidata's P18 values are canonically http. The ingestion service refuses
    // non-https sources, so without this every candidate image is rejected.
    expect(
      cleanImageUrl('http://commons.wikimedia.org/wiki/Special:FilePath/Hampi.jpg'),
    ).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Hampi.jpg');
  });

  it('does not upgrade an arbitrary http host', () => {
    // The https rule is a safety control, not a formatting preference. Only
    // Wikimedia is known to serve the identical resource over TLS.
    const url = 'http://example.com/photo.jpg';
    expect(cleanImageUrl(url)).toBe(url);
  });

  it('strips the query and upgrades the scheme together', () => {
    expect(
      cleanImageUrl('http://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg?utm_source=x'),
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg');
  });
});

/**
 * Every enriched record listed its hero photograph twice, because the Wikidata
 * P18 URL and the Wikipedia lead-image URL are different strings for the same
 * file. Identity has to be the Commons title, not the URL.
 */
describe('dedupeImages', () => {
  it('collapses the same file arriving in two URL forms', () => {
    const merged = dedupeImages([
      { commonsUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Hampi.jpg' },
      {
        commonsUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg?utm_source=x',
        role: 'article-lead',
      },
    ]);
    expect(merged).toHaveLength(1);
  });

  it('keeps the P18 image as the hero rather than the article lead', () => {
    const merged = dedupeImages([
      { commonsUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Hampi.jpg' },
      { commonsUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg', role: 'article-lead' },
    ]);
    expect(merged[0].role).toBeUndefined();
  });

  it('keeps genuinely different files', () => {
    const merged = dedupeImages([
      { commonsUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Hampi.jpg' },
      { commonsUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Virupaksha.jpg' },
    ]);
    expect(merged).toHaveLength(2);
  });

  it('drops entries with no URL instead of emitting a broken image', () => {
    expect(dedupeImages([{ commonsUrl: null }, {}])).toEqual([]);
  });

  it('cleans the URLs it keeps', () => {
    const [image] = dedupeImages([
      { commonsUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hampi.jpg?utm_source=x' },
    ]);
    expect(image.commonsUrl).not.toContain('?');
  });

  it('handles an empty or missing list', () => {
    expect(dedupeImages([])).toEqual([]);
    expect(dedupeImages()).toEqual([]);
  });
});
