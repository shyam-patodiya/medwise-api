import { IsIn, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { ListQueryDto } from '../../../../common/dto/list-query.dto.js';
import { Optional } from '../../../../common/dto/text.js';

export const AUDIT_TYPES = [
  'signin',
  'user',
  'role',
  'catalogue',
  'stock',
  'purchase',
  'bill',
  'approval',
  'refused',
  'patient',
  'store',
  'opd',
  'export',
  'console',
  'portal',
  'tax',
] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ListAuditLogDto extends ListQueryDto {
  @Optional()
  @IsIn(AUDIT_TYPES)
  type?: (typeof AUDIT_TYPES)[number];

  @Optional()
  @IsString()
  @MaxLength(100)
  userName?: string;

  @Optional()
  @IsUUID()
  storeId?: string;

  /** Days are counted in Indian time. */
  @Optional()
  @Matches(DAY, { message: 'Enter the date as YYYY-MM-DD.' })
  from?: string;

  @Optional()
  @Matches(DAY, { message: 'Enter the date as YYYY-MM-DD.' })
  to?: string;
}
