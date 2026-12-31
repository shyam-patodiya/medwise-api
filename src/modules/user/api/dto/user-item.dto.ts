export class UserAssignmentDto {
  /** null for the Owner, whose role covers every store. */
  storeId!: string | null;
  roleId!: string;
  roleName!: string;
  template!: string;
}

export class LicenceChangeDto {
  at!: string;
  byName!: string;
  from!: string;
  to!: string;
}

export class UserItemDto {
  id!: string;
  name!: string;
  mobile!: string;
  email!: string | null;
  pharmacistLicenceNo!: string | null;
  status!: 'pending_approval' | 'invited' | 'active' | 'disabled';
  /** Send it back when approving. Changes with every change of an invitation. */
  invitationId!: string;
  invitedByName!: string | null;
  invitedById!: string | null;
  /** Never accepted and never signed in, so the contacts of an invitation can be corrected. */
  neverUsed!: boolean;
  approvedByName!: string | null;
  approvedAt!: Date | null;
  contactPhone!: string | null;
  /** While invited. */
  invitedUntil!: Date | null;
  hasPin!: boolean;
  lastSignInAt!: Date | null;
  rowVersion!: number;
  /** Approves prescriptions in at least one store. */
  approves!: boolean;
  /** Has not set their own PIN. */
  pinWaiting!: boolean;
  /** Oldest first. */
  licenceHistory!: LicenceChangeDto[];
  assignments!: UserAssignmentDto[];
}

export class UsersListResultDto {
  items!: UserItemDto[];
  nextCursor!: string | null;
  /** Of all pages of this search. */
  total!: number;
}
