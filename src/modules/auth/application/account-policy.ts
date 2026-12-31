/** The limits of account recovery and invitations, in one place (DEC-55). */
export const ACCOUNT_POLICY = {
  // DEC-55 (a): approved provisionally. They may change with the security policy.
  wrongTries: 3,
  waitMinutes: [1, 5, 15, 60],
  invitationDays: 7,
  // DEC-54 (3): decided.
  recoveryHours: 24,
  // DEC-55 (b1): PENDING the Product Owner. The stricter proposed value is used.
  approverAccountAgeDays: 7,
  /** How long a person has to finish their own contact change. Not a PRD value. */
  changeMinutes: 30,
};
// DEC-55 (b2), PENDING: a code works 5 minutes with 3 tries, as at sign-in, and not the proposed 5.
