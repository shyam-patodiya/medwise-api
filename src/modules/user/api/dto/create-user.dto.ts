import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsNotEmpty,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Trim, TrimToNull } from '../../../../common/dto/text.js';

const present = (_dto: unknown, value: unknown) =>
  value !== undefined && value !== null;

export class CreateUserDto {
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @Matches(/^[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number.' })
  mobile!: string;

  @TrimToNull()
  @ValidateIf(present)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string | null;

  @TrimToNull()
  @ValidateIf(present)
  @MaxLength(60)
  pharmacistLicenceNo?: string | null;

  /** For switching at the counter. Left out for a pharmacist, who sets their own (DEC-51). */
  @ValidateIf(present)
  @Matches(/^\d{4,6}$/, { message: 'Enter a PIN of digits.' })
  pin?: string;

  @IsUUID()
  roleId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  storeIds!: string[];
}
