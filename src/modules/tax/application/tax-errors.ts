import { ApiException } from '../../../common/errors/api-error.exception.js';

export const onField = (field: string, message: string) =>
  new ApiException(422, 'VALIDATION', message, field);
export const conflict = (code: string, message: string) =>
  new ApiException(409, code, message);
export const unknown = (what: string) =>
  new ApiException(404, 'NOT_FOUND', `${what} was not found.`);
