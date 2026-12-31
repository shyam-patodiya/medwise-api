import { isEmail } from 'class-validator';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import type { SignInUser } from '../../user/application/user-sign-in.service.js';
import type { ContactType } from './codes.service.js';

/** The stored form of a typed contact, or the error beside the field. */
export function normalise(type: ContactType, value: string): string {
  if (type === 'email') {
    if (isEmail(value)) return value.toLowerCase();
  } else if (/^[6-9]\d{9}$/.test(value)) {
    return value;
  }
  throw new ApiException(
    400,
    'VALIDATION',
    type === 'email'
      ? 'Enter a valid email address.'
      : 'Enter a 10-digit mobile number.',
    'value',
  );
}

/** The contact that may receive codes, or null. */
export function confirmedContact(
  user: SignInUser,
  type: ContactType,
): string | null {
  if (type === 'email') {
    return user.emailConfirmed && user.email ? user.email.toLowerCase() : null;
  }
  return user.mobileConfirmed ? user.mobile : null;
}

export function confirmedContacts(user: SignInUser): string[] {
  return (['mobile', 'email'] as const)
    .map((type) => confirmedContact(user, type))
    .filter((value): value is string => !!value);
}
