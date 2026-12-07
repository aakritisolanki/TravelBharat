import pino from 'pino';
import env from './env.js';

/**
 * Structured application logger.
 *
 * Development gets human-readable output via pino-pretty; production emits
 * newline-delimited JSON, which is what log aggregators actually consume.
 */
const logger = pino({
  level: env.LOG_LEVEL,
  transport: env.isProduction
    ? undefined
    : {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      },
  // Belt and braces: even if a secret is accidentally passed to the logger,
  // it never reaches the log sink.
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'password',
      'passwordHash',
      '*.password',
      '*.passwordHash',
    ],
    censor: '[redacted]',
  },
});

export default logger;
