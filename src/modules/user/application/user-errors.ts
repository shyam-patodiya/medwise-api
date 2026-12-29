import { duplicateAs } from '../../../common/errors/record-errors.js';

const mobileDuplicate = duplicateAs(
  'mobile',
  'This mobile number is already registered.',
);
const emailDuplicate = duplicateAs(
  'email',
  'This email address is already registered.',
);
/** Names the field that is already used: mobile, or email. */
export const contactTaken = (error: unknown): never =>
  (error as { constraint?: string }).constraint === 'app_user_email_once'
    ? emailDuplicate(error)
    : mobileDuplicate(error);
