import { duplicateAs } from '../../../common/errors/record-errors.js';

const mobileDuplicate = duplicateAs(
  'mobile',
  'This mobile number is already registered.',
);
const emailDuplicate = duplicateAs(
  'email',
  'This email address is already registered.',
);
/** Names the field that another account or open invitation holds. */
export const contactTaken = (error: unknown): never => {
  const { constraint, detail } = error as {
    constraint?: string;
    detail?: string;
  };
  const email =
    constraint === 'contact_reservation_pkey' && detail?.includes('(email,');
  return email ? emailDuplicate(error) : mobileDuplicate(error);
};
