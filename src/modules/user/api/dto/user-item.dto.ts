export class UserAssignmentDto {
  /** null for the Owner, whose role covers every store. */
  storeId!: string | null;
  roleId!: string;
  roleName!: string;
  template!: string;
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
  assignments!: UserAssignmentDto[];
}

export class UsersListResultDto {
  items!: UserItemDto[];
  nextCursor!: string | null;
  /** Of all pages of this search. */
  total!: number;
}
