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
  status!: 'active' | 'disabled';
  hasPin!: boolean;
  lastSignInAt!: Date | null;
  rowVersion!: number;
  /** Approves prescriptions in at least one store. */
  approves!: boolean;
  /** An approver who has not set their own PIN. */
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
