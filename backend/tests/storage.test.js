import { describe, it, expect } from 'vitest';
import { keyForUrl, ingestImageFromUrl, ImageRejected } from '../src/services/storage.service.js';

/**
 * Storage service guards.
 *
 * The ingestion path takes a URL from an external source and writes bytes to
 * disk, so its rejection rules are the security boundary. These cover the
 * checks that do not need a network round trip.
 */

describe('keyForUrl', () => {
  it('is deterministic, so re-ingesting the same source reuses the stored copy', () => {
    const url = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg';
    expect(keyForUrl(url)).toBe(keyForUrl(url));
  });

  it('separates different sources', () => {
    expect(keyForUrl('https://example.com/a.jpg')).not.toBe(keyForUrl('https://example.com/b.jpg'));
  });

  it('produces a filesystem-safe key', () => {
    // Source URLs contain slashes, percent-encoding and commas; the key must
    // not, or it would escape the uploads directory.
    const key = keyForUrl('https://x.test/a/b%2C_c,d.jpg?q=1');
    expect(key).toMatch(/^[a-f0-9]+$/);
    expect(key).not.toMatch(/[/\\.]/);
  });
});

describe('ingestImageFromUrl rejections', () => {
  it('refuses a non-URL', async () => {
    await expect(ingestImageFromUrl('not a url')).rejects.toBeInstanceOf(ImageRejected);
  });

  it('refuses plain http, which could be tampered with in transit', async () => {
    await expect(ingestImageFromUrl('http://example.com/a.jpg')).rejects.toThrow(/non-https/);
  });

  it('refuses non-http schemes outright', async () => {
    // file: would read from the local disk; data: would bypass every check.
    await expect(ingestImageFromUrl('file:///etc/passwd')).rejects.toBeInstanceOf(ImageRejected);
    await expect(ingestImageFromUrl('data:image/png;base64,iVBORw0KGgo=')).rejects.toBeInstanceOf(
      ImageRejected,
    );
  });
});
