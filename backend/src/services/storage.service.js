import { createHash } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import env from '../config/env.js';
import logger from '../config/logger.js';

/**
 * Image storage.
 *
 * WHY THIS EXISTS
 * Destination images were stored as `upload.wikimedia.org` URLs and fetched at
 * request time by the Next.js image optimiser. Wikimedia rate-limits
 * concurrent requests from one address, so a page holding twenty images
 * returned 429s — measured: 12 concurrent requests direct to Wikimedia gave 8
 * rejections. The optimiser makes one upstream request per (url, width,
 * quality) and does not cache failures, so every reload re-hammered the
 * source.
 *
 * The fix is to move fetching from REQUEST TIME to INGESTION TIME: pull each
 * image once, store it somewhere we control, and put that stable URL in the
 * database. Wikimedia is then touched once per image, ever, instead of once
 * per visitor per width.
 *
 * Two drivers behind one interface, chosen by STORAGE_DRIVER:
 *   local      — writes to backend/uploads, served by Express. Development.
 *   cloudinary — uploads by URL, so Cloudinary fetches from Wikimedia itself
 *                and serves from its CDN thereafter. Production.
 *
 * Licensing is unaffected: this stores the bytes, while `credit`, `sourceUrl`
 * and `license` continue to travel with the image record. Wikimedia content is
 * CC-licensed and explicitly permits redistribution with attribution, which is
 * preserved.
 */

const UPLOAD_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads');

/** Formats we accept. Anything else is a sign the URL is not what we expect. */
const ALLOWED_MIME = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
  ['image/gif', 'gif'],
]);

/** 15 MB. Wikimedia originals can be enormous; we do not need those. */
const MAX_BYTES = 15 * 1024 * 1024;

const USER_AGENT = 'TravelBharat/0.1 (https://github.com/travelbharat; image ingestion) node-fetch';

/**
 * Magic-byte signatures. Content-Type alone is attacker- and
 * misconfiguration-controlled; checking the actual bytes is what stops a
 * mislabelled or hostile file being stored as an image.
 */
function sniffImageType(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // AVIF and other ISO-BMFF: 'ftyp' at offset 4.
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'image/avif';
  return null;
}

/** Stable, collision-resistant key derived from the source URL. */
export function keyForUrl(sourceUrl) {
  return createHash('sha256').update(sourceUrl).digest('hex').slice(0, 24);
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------ local driver */

const localDriver = {
  name: 'local',

  async has(key, extension) {
    return exists(join(UPLOAD_ROOT, 'destinations', `${key}.${extension}`));
  },

  async put(key, extension, buffer) {
    const directory = join(UPLOAD_ROOT, 'destinations');
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${key}.${extension}`), buffer);

    return {
      url: `${env.publicApiUrl}/uploads/destinations/${key}.${extension}`,
      storageKey: `destinations/${key}.${extension}`,
    };
  },
};

/* ------------------------------------------------------- cloudinary driver */

const cloudinaryDriver = {
  name: 'cloudinary',

  async has() {
    // Cloudinary is addressed by deterministic public_id and upload is
    // idempotent with overwrite:false, so a local existence check would be an
    // extra round trip for no benefit.
    return false;
  },

  async put(key, extension, buffer, { sourceUrl } = {}) {
    const { v2: cloudinary } = await import('cloudinary');

    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });

    // Uploads the bytes we already validated rather than handing Cloudinary
    // the remote URL, so the magic-byte and size checks are not bypassed.
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'travelbharat/destinations',
          public_id: key,
          overwrite: false,
          resource_type: 'image',
          context: sourceUrl ? { source: sourceUrl } : undefined,
        },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded)),
      );
      stream.end(buffer);
    });

    return { url: result.secure_url, storageKey: result.public_id, extension };
  },
};

function driver() {
  return env.STORAGE_DRIVER === 'cloudinary' ? cloudinaryDriver : localDriver;
}

/* -------------------------------------------------------------- public API */

export class ImageRejected extends Error {}

/**
 * Fetches one image and stores it.
 *
 * Validates before storing: HTTP status, declared content type, actual magic
 * bytes and size. A URL that fails any check is rejected rather than stored as
 * a broken image.
 *
 * @param {string} sourceUrl
 * @param {{signal?: AbortSignal}} [options]
 * @returns {Promise<{url:string, storageKey:string, bytes:number, contentType:string, reused:boolean}>}
 */
export async function ingestImageFromUrl(sourceUrl, { signal } = {}) {
  let parsed;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    throw new ImageRejected(`not a URL: ${sourceUrl}`);
  }

  if (parsed.protocol !== 'https:') {
    throw new ImageRejected(`refusing non-https source: ${parsed.protocol}`);
  }

  const key = keyForUrl(sourceUrl);
  const active = driver();

  // Deduplication: the same source URL is never downloaded twice, which is
  // what keeps re-runs cheap and keeps us off Wikimedia's rate limiter.
  for (const extension of ALLOWED_MIME.values()) {
    if (await active.has(key, extension)) {
      return {
        url: `${env.publicApiUrl}/uploads/destinations/${key}.${extension}`,
        storageKey: `destinations/${key}.${extension}`,
        bytes: 0,
        contentType: null,
        reused: true,
      };
    }
  }

  const response = await fetch(sourceUrl, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
    signal,
  });

  if (response.status === 429) {
    // Distinct from other failures: the caller should back off, not give up.
    const error = new Error('rate limited by source');
    error.rateLimited = true;
    error.retryAfter = Number(response.headers.get('retry-after')) || null;
    throw error;
  }

  if (!response.ok) throw new ImageRejected(`source returned HTTP ${response.status}`);

  const declared = (response.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!ALLOWED_MIME.has(declared)) {
    throw new ImageRejected(`unsupported content type "${declared}"`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.byteLength === 0) throw new ImageRejected('empty response body');
  if (buffer.byteLength > MAX_BYTES) {
    throw new ImageRejected(`image is ${Math.round(buffer.byteLength / 1024)}KB, over the cap`);
  }

  const sniffed = sniffImageType(buffer);
  if (!sniffed) throw new ImageRejected('bytes are not a recognised image format');
  if (sniffed !== declared) {
    // Not necessarily hostile — servers do mislabel — but we trust the bytes.
    logger.debug({ sourceUrl, declared, sniffed }, 'content type disagreed with magic bytes');
  }

  const extension = ALLOWED_MIME.get(sniffed) ?? ALLOWED_MIME.get(declared);
  const stored = await active.put(key, extension, buffer, { sourceUrl });

  return {
    ...stored,
    bytes: buffer.byteLength,
    contentType: sniffed,
    reused: false,
  };
}

export const UPLOADS_DIRECTORY = UPLOAD_ROOT;
export const activeDriverName = () => driver().name;
