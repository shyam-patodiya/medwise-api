import { ApiException } from '../../../common/errors/api-error.exception.js';
import { duplicateAs } from '../../../common/errors/record-errors.js';

export const nameTaken = duplicateAs(
  'name',
  'A role with this name already exists.',
);

export const reasonNeeded = () =>
  new ApiException(
    400,
    'VALIDATION',
    'Give a reason for changing the rights.',
    'reason',
  );
