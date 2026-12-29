import type { ValidationError } from '@nestjs/common';
import { ApiException } from './api-error.exception.js';

/** Turns the first class-validator failure into the shared error shape, e.g. field "lines.0.packs". */
export function toValidationException(errors: ValidationError[]): ApiException {
  const path: string[] = [];
  let current: ValidationError | undefined = errors[0];
  while (current) {
    path.push(current.property);
    if (current.constraints) break;
    current = current.children?.[0];
  }
  const message =
    Object.values(current?.constraints ?? {})[0] ?? 'The request is not valid.';
  return new ApiException(400, 'VALIDATION', message, path.join('.') || null);
}
