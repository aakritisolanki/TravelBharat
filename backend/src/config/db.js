import mongoose from 'mongoose';
import env from './env.js';
import logger from './logger.js';

/**
 * `strictQuery` makes Mongoose strip query fields that are not in the schema
 * rather than passing them through to the driver — a useful second line of
 * defence behind Zod validation.
 */
mongoose.set('strictQuery', true);

export async function connectDatabase() {
  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB connection error'));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));

  await mongoose.connect(env.MONGODB_URI, {
    // Fail fast at boot instead of hanging for the 30s default.
    serverSelectionTimeoutMS: 10_000,
  });

  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.connection.close(false);
  logger.info('MongoDB connection closed');
}

export default mongoose;
