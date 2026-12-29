import { DatabaseError } from 'pg';
import { ApiException } from './api-error.exception.js';

export const notFound = (what: string) =>
  new ApiException(404, 'NOT_FOUND', `${what} was not found.`);

export const stale = () =>
  new ApiException(
    409,
    'STALE',
    'Someone else changed this record. Reload and try again.',
    'rowVersion',
  );

/** Names the field when a unique value is already used. */
export const duplicateAs =
  (field: string, message: string) =>
  (error: unknown): never => {
    if (error instanceof DatabaseError && error.code === '23505') {
      throw new ApiException(409, 'DUPLICATE', message, field);
    }
    throw error;
  };
