import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { TrimToNull } from '../../../../common/dto/text.js';

export class CreatePatientDto {
  @Matches(/^[6-9]\d{9}$/, {
    message: 'Enter a 10 digit mobile number that starts with 6, 7, 8 or 9.',
  })
  phone!: string;

  @IsOptional()
  @TrimToNull()
  @MaxLength(100)
  name?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(300)
  address?: string | null;

  @IsOptional()
  @TrimToNull()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Enter the date of birth as YYYY-MM-DD.',
  })
  @IsDateString({ strict: true }, { message: 'Enter a real date of birth.' })
  dob?: string | null;

  /** For someone who knows their age and not the date. Left out when dob is given. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  age?: number | null;

  /** Records consent now. Anything beyond the phone needs it (CUS-02). */
  @IsBoolean()
  consentGiven!: boolean;
}
