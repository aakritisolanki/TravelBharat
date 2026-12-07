import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

/**
 * Environment schema.
 *
 * This is validated once, at boot, before anything else starts. A missing or
 * malformed variable crashes the process immediately with a readable report
 * instead of surfacing later as an obscure runtime failure — most importantly,
 * it makes it impossible to start the server signing JWTs with `undefined`.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),

    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

    // 32 chars is the practical floor for an HS256 secret.
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().default('8h'),

    // Comma-separated allowlist. Never "*" — see ARCHITECTURE.md §10.
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    STORAGE_DRIVER: z.enum(['local', 'cloudinary']).default('local'),

    /**
     * Absolute base URL this API is reachable at. Locally-stored images are
     * served from here, and their absolute URL is written into the database —
     * so it must be the address a browser can actually reach, not an internal
     * one.
     */
    PUBLIC_API_URL: z.string().url().optional(),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),

    // 'silent' disables output entirely — used by the test suite.
    LOG_LEVEL: z
      .enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'])
      .default('info'),

    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  })
  // Cloudinary credentials are only required when that driver is actually selected.
  .refine(
    (cfg) =>
      cfg.STORAGE_DRIVER !== 'cloudinary' ||
      Boolean(cfg.CLOUDINARY_CLOUD_NAME && cfg.CLOUDINARY_API_KEY && cfg.CLOUDINARY_API_SECRET),
    {
      message:
        'STORAGE_DRIVER=cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET',
      path: ['STORAGE_DRIVER'],
    },
  );

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');

  // Deliberately console.error, not the logger: the logger depends on this module.
  console.error(`\nInvalid environment configuration:\n${details}\n`);
  console.error('Copy .env.example to .env and fill in the required values.\n');
  process.exit(1);
}

const env = Object.freeze({
  ...parsed.data,
  publicApiUrl: parsed.data.PUBLIC_API_URL ?? `http://localhost:${parsed.data.PORT}`,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
  isDevelopment: parsed.data.NODE_ENV === 'development',
  isTest: parsed.data.NODE_ENV === 'test',
});

export default env;
