import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Optional, Trim, TrimToNull } from '../../../../common/dto/text.js';

const present = (_dto: unknown, value: unknown) =>
  value !== undefined && value !== null;

export class UpdateUserDto {
  @Optional()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @Optional()
  @Matches(/^[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number.' })
  mobile?: string;

  @TrimToNull()
  @ValidateIf(present)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string | null;

  @TrimToNull()
  @ValidateIf(present)
  @MaxLength(60)
  pharmacistLicenceNo?: string | null;

  /** Send roleId and storeIds together to change them. */
  @Optional()
  @IsUUID()
  roleId?: string;

  @Optional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  storeIds?: string[];

  @IsInt()
  rowVersion!: number;
}
