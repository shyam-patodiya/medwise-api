import { IsNotEmpty, IsObject, IsUUID, MaxLength } from 'class-validator';
import { Optional, Trim } from '../../../../common/dto/text.js';

export class CreateRoleDto {
  @Trim()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @IsUUID()
  copyFromRoleId!: string;

  /** Module to actions, e.g. {"billing": ["view", "create"]}. Left out means the same as the copied role. */
  @Optional()
  @IsObject()
  permissions?: Record<string, unknown>;

  /** Needed when the rights differ. */
  @Optional()
  @Trim()
  @MaxLength(100)
  reason?: string;
}
