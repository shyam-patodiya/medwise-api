import { IsUUID, ValidateIf } from 'class-validator';

export class LockCounterDto {
  /** The store the screen is in. Only checked: the lock is on the session. */
  @ValidateIf((dto: LockCounterDto) => dto.storeId !== undefined)
  @IsUUID()
  storeId?: string;
}
