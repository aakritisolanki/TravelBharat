import * as service from '../services/taxonomy.service.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/* ------------------------------------------------------------------ States */

export const listStates = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listStates(req.validated.query);
  return sendSuccess(res, { data, meta, message: 'States retrieved successfully' });
});

export const getState = asyncHandler(async (req, res) => {
  const data = await service.getStateBySlug(req.validated.params.slug);
  return sendSuccess(res, { data, message: 'State retrieved successfully' });
});

export const adminListStates = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listStates(req.validated.query, {
    includeUnpublished: true,
  });
  return sendSuccess(res, { data, meta, message: 'States retrieved successfully' });
});

export const createState = asyncHandler(async (req, res) => {
  const data = await service.createState(req.validated.body);
  return sendSuccess(res, { data, statusCode: 201, message: 'State created successfully' });
});

export const updateState = asyncHandler(async (req, res) => {
  const data = await service.updateState(req.validated.params.id, req.validated.body);
  return sendSuccess(res, { data, message: 'State updated successfully' });
});

export const deleteState = asyncHandler(async (req, res) => {
  await service.deleteState(req.validated.params.id);
  return res.status(204).send();
});

/* ------------------------------------------------------------------ Cities */

export const listCities = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listCities(req.validated.query);
  return sendSuccess(res, { data, meta, message: 'Cities retrieved successfully' });
});

export const getCity = asyncHandler(async (req, res) => {
  const { stateSlug, citySlug } = req.validated.params;
  const data = await service.getCityBySlug(stateSlug, citySlug);
  return sendSuccess(res, { data, message: 'City retrieved successfully' });
});

export const adminListCities = asyncHandler(async (req, res) => {
  const { data, meta } = await service.listCities(req.validated.query, {
    includeUnpublished: true,
  });
  return sendSuccess(res, { data, meta, message: 'Cities retrieved successfully' });
});

export const createCity = asyncHandler(async (req, res) => {
  const data = await service.createCity(req.validated.body);
  return sendSuccess(res, { data, statusCode: 201, message: 'City created successfully' });
});

export const updateCity = asyncHandler(async (req, res) => {
  const data = await service.updateCity(req.validated.params.id, req.validated.body);
  return sendSuccess(res, { data, message: 'City updated successfully' });
});

export const deleteCity = asyncHandler(async (req, res) => {
  await service.deleteCity(req.validated.params.id);
  return res.status(204).send();
});

/* -------------------------------------------------------------- Categories */

export const listCategories = asyncHandler(async (_req, res) => {
  const data = await service.listCategories();
  return sendSuccess(res, { data, message: 'Categories retrieved successfully' });
});

export const getCategory = asyncHandler(async (req, res) => {
  const { category, destinations, meta } = await service.getCategoryBySlug(
    req.validated.params.slug,
    req.validated.query,
  );
  return sendSuccess(res, {
    data: { category, destinations },
    meta,
    message: 'Category retrieved successfully',
  });
});

export const adminListCategories = asyncHandler(async (_req, res) => {
  const data = await service.listCategories({ includeInactive: true });
  return sendSuccess(res, { data, message: 'Categories retrieved successfully' });
});

export const createCategory = asyncHandler(async (req, res) => {
  const data = await service.createCategory(req.validated.body);
  return sendSuccess(res, { data, statusCode: 201, message: 'Category created successfully' });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const data = await service.updateCategory(req.validated.params.id, req.validated.body);
  return sendSuccess(res, { data, message: 'Category updated successfully' });
});

/** Disable rather than delete — see the delete rule in taxonomy.service.js. */
export const setCategoryActive = asyncHandler(async (req, res) => {
  const { category, affectedDestinations } = await service.setCategoryActive(
    req.validated.params.id,
    req.validated.body.isActive,
  );

  return sendSuccess(res, {
    data: category,
    meta: { affectedDestinations },
    message: affectedDestinations
      ? `Category disabled — ${affectedDestinations} destination(s) use it and are no longer listed under it`
      : `Category ${category.isActive ? 'enabled' : 'disabled'}`,
  });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  await service.deleteCategory(req.validated.params.id);
  return res.status(204).send();
});
