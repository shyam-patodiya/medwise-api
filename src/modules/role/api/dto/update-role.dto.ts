import { IsInt, IsNotEmpty, IsObject, MaxLength } from 'class-validator';
import { Optional, Trim } from '../../../../common/dto/text.js';

export class UpdateRoleDto {
  @Optional()
  @Trim()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @Optional()
  @IsObject()
  permissions?: Record<string, unknown>;

  @Optional()
  @Trim()
  @MaxLength(100)
  reason?: string;

  @IsInt()
  rowVersion!: number;
}
