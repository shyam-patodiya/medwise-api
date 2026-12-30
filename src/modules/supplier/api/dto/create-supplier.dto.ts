import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim, TrimToNull } from '../../../../common/dto/text.js';

export class CreateSupplierDto {
  @Trim()
  @IsNotEmpty({ message: 'Enter the supplier name.' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @TrimToNull()
  @Matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/, {
    message: 'Enter a valid GSTIN.',
  })
  gstin?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(100)
  contact?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(20)
  phone?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(300)
  address?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(60)
  city?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(60)
  paymentTerms?: string | null;

  @IsBoolean()
  active!: boolean;
}
