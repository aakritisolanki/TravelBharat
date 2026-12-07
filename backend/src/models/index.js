/**
 * Single import point for the data layer.
 *
 * Importing this module registers every schema with Mongoose, which matters
 * because the models resolve each other lazily via `mongoose.model(name)`
 * inside statics to avoid circular imports. Anything that touches the database
 * should import from here rather than from individual model files.
 */
export { User, USER_ROLES, BCRYPT_ROUNDS } from './User.js';
export { State, STATE_TYPES, REGIONS } from './State.js';
export { City } from './City.js';
export { Category } from './Category.js';
export { Destination, MONTHS, WEEKDAYS } from './Destination.js';
export { default as imageSchema } from './schemas/image.schema.js';
export {
  default as geoPointSchema,
  toGeoPoint,
  fromGeoPoint,
} from './schemas/geoPoint.schema.js';
