export class AuditItemDto {
  id!: string;
  accountId!: string;
  accountName!: string;
  at!: Date;
  storeId!: string | null;
  storeName!: string;
  userName!: string;
  type!: string;
  action!: string;
  /** What changed, field by field. */
  detail!: string;
}

export class AuditListResultDto {
  items!: AuditItemDto[];
  total!: number;
  /** Names to filter by. */
  users!: string[];
}
