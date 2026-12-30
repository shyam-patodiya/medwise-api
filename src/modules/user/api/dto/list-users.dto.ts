import { Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Optional } from '../../../../common/dto/text.js';

export class ListUsersDto {
  @Optional()
  @IsUUID()
  cursor?: string;

  /** Part of the name, mobile or email. */
  @Optional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
