import { param, validationResult } from 'express-validator';
import { ApiError } from '../utils/http.js';

/** Run express-validator chains and return a 422 with field errors. */
export const validate = (req, _res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const errors = result.array().map((e) => ({ field: e.path, message: e.msg }));
  next(new ApiError(422, errors[0]?.message || 'Validation failed', errors));
};

/**
 * For a body field that must be ONE id: put `.custom(singleValue).bail()` before
 * `.isMongoId()`. express-validator runs isMongoId on each element of an array,
 * so `["<id1>", "<id2>"]` passes it — and Mongoose turns an array into `$in`,
 * matching any of those documents. Objects never pass either.
 */
export const singleValue = (value) => {
  if (Array.isArray(value) || (value !== null && typeof value === 'object')) throw new Error('Expected a single value');
  return true;
};

export const idParam =(...names) => [...names.map((n) => param(n, 'Invalid id').isMongoId()), validate];
