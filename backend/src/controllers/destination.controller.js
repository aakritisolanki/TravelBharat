import * as service from '../services/destination.service.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/* ----------------------------------------------------------------- Public */

export const list = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listDestinations(req.validated.query);
  return sendSuccess(res, { data, meta, message: 'Destinations retrieved successfully' });
});

export const getByPath = asyncHandler(async (req, res) => {
  const { stateSlug, citySlug, slug } = req.validated.params;
  const destination = await service.getDestinationByPath(stateSlug, citySlug, slug);

  // Not awaited: a failed counter increment must never fail the page.
  service.recordView(destination._id);

  return sendSuccess(res, { data: destination, message: 'Destination retrieved successfully' });
});

export const nearby = asyncHandler(async (req, res) => {
  const { data, strategy } = await service.getNearby(
    req.validated.params.id,
    req.validated.query.limit,
  );
  return sendSuccess(res, {
    data,
    // Exposed so the UI can label the section honestly ("Nearby" vs "Also in
    // this city") rather than implying proximity it did not compute.
    meta: { strategy },
    message: 'Nearby attractions retrieved successfully',
  });
});

/* ------------------------------------------------------------------ Admin */

export const adminList = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listDestinations(req.validated.query, {
    includeUnpublished: true,
  });
  return sendSuccess(res, { data, meta, message: 'Destinations retrieved successfully' });
});

export const adminGet = asyncHandler(async (req, res) => {
  const destination = await service.getDestinationById(req.validated.params.id);
  return sendSuccess(res, { data: destination, message: 'Destination retrieved successfully' });
});

export const create = asyncHandler(async (req, res) => {
  const destination = await service.createDestination(req.validated.body);
  return sendSuccess(res, {
    data: destination,
    statusCode: 201,
    message: 'Destination created successfully',
  });
});

export const update = asyncHandler(async (req, res) => {
  const destination = await service.updateDestination(req.validated.params.id, req.validated.body);
  return sendSuccess(res, { data: destination, message: 'Destination updated successfully' });
});

export const remove = asyncHandler(async (req, res) => {
  await service.deleteDestination(req.validated.params.id);
  return res.status(204).send();
});

export const verify = asyncHandler(async (req, res) => {
  const destination = await service.setVerified(
    req.validated.params.id,
    req.validated.body.verified,
    req.user._id,
  );
  return sendSuccess(res, {
    data: destination,
    message: `Destination marked as ${destination.verified ? 'verified' : 'unverified'}`,
  });
});

export const publish = asyncHandler(async (req, res) => {
  const destination = await service.setPublished(
    req.validated.params.id,
    req.validated.body.published,
  );
  return sendSuccess(res, {
    data: destination,
    message: `Destination ${destination.published ? 'published' : 'unpublished'}`,
  });
});

export const addImage = asyncHandler(async (req, res) => {
  const destination = await service.addImage(req.validated.params.id, req.validated.body);
  return sendSuccess(res, {
    data: destination,
    statusCode: 201,
    message: 'Image added successfully',
  });
});

export const removeImage = asyncHandler(async (req, res) => {
  const destination = await service.removeImage(
    req.validated.params.id,
    req.validated.params.imageId,
  );
  return sendSuccess(res, { data: destination, message: 'Image removed successfully' });
});
