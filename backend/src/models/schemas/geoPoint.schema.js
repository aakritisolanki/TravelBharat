import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * GeoJSON Point, stored in the form MongoDB's 2dsphere index requires.
 *
 * IMPORTANT: GeoJSON is [longitude, latitude] — the reverse of the
 * "lat, lng" ordering used in most human-facing sources. Getting this wrong
 * silently places Indian destinations in the wrong hemisphere, so the
 * validator below enforces plausible ranges for each position.
 */
export const geoPointSchema = new Schema(
  {
    type: {
      type: String,
      enum: {
        values: ['Point'],
        message: 'Coordinates must be a GeoJSON Point',
      },
      default: 'Point',
    },
    coordinates: {
      type: [Number],
      required: [true, 'Coordinates are required when a location is provided'],
      validate: [
        {
          validator: (value) => Array.isArray(value) && value.length === 2,
          message: 'Coordinates must be exactly [longitude, latitude]',
        },
        {
          validator: (value) => !value?.length || (value[0] >= -180 && value[0] <= 180),
          message: 'Longitude must be between -180 and 180',
        },
        {
          validator: (value) => !value?.length || (value[1] >= -90 && value[1] <= 90),
          message: 'Latitude must be between -90 and 90',
        },
      ],
    },
  },
  { _id: false },
);

/**
 * Builds a GeoJSON Point from human-ordered latitude/longitude.
 * Seed data and admin forms use lat/lng; this is the single conversion point.
 *
 * @param {number|null|undefined} latitude
 * @param {number|null|undefined} longitude
 * @returns {{type:'Point', coordinates:[number,number]}|undefined}
 */
export function toGeoPoint(latitude, longitude) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return undefined;
  if (Number.isNaN(latitude) || Number.isNaN(longitude)) return undefined;
  return { type: 'Point', coordinates: [longitude, latitude] };
}

/**
 * Reads a GeoJSON Point back into human-ordered latitude/longitude for API
 * responses, so clients never have to know about the reversed storage order.
 *
 * @param {{coordinates?: number[]}|null|undefined} point
 * @returns {{latitude:number, longitude:number}|null}
 */
export function fromGeoPoint(point) {
  const coordinates = point?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  return { latitude: coordinates[1], longitude: coordinates[0] };
}

export default geoPointSchema;
