import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Trim, TrimToNull } from '../../../../common/dto/text.js';

export const ITEM_TYPES = [
  'medicine',
  'product',
  'lab',
  'consultation',
] as const;
export const SCHEDULES = ['OTC', 'H', 'H1', 'X', 'NARC'] as const;

export class CreateMedicineDto {
  @IsIn(ITEM_TYPES)
  type!: (typeof ITEM_TYPES)[number];

  @Trim()
  @IsNotEmpty({ message: 'Enter the name.' })
  @MaxLength(120)
  brand!: string;

  @Trim()
  @IsString()
  @MaxLength(200)
  generic!: string;

  @Trim()
  @IsString()
  @MaxLength(40)
  strength!: string;

  @Trim()
  @IsString()
  @MaxLength(40)
  form!: string;

  @Trim()
  @IsString()
  @MaxLength(60)
  packDescription!: string;

  @IsInt()
  @Min(1)
  @Max(100000)
  unitsPerPack!: number;

  @Trim()
  @IsString()
  @MaxLength(30)
  unitName!: string;

  @Trim()
  @IsString()
  @MaxLength(120)
  manufacturer!: string;

  @Trim()
  @IsNotEmpty({ message: 'Enter the HSN code.' })
  @MaxLength(12)
  hsn!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  gstRate!: number;

  @IsIn(SCHEDULES)
  schedule!: (typeof SCHEDULES)[number];

  /** Rupees with up to two decimals. */
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Enter the MRP in rupees, with up to two decimals.' },
  )
  @Min(0)
  @Max(10_000_000)
  mrp!: number;

  @IsInt()
  @Min(0)
  lowStockLevel!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  lowStockPct?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  targetStock?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  minAge?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  maxAge?: number | null;

  @Trim()
  @IsString()
  @MaxLength(50)
  barcode!: string;

  @IsBoolean()
  allowLooseSale!: boolean;

  @IsOptional()
  @TrimToNull()
  @MaxLength(500)
  remarks?: string | null;

  /** Only for a consultation: the doctor it belongs to. */
  @ValidateIf((dto: CreateMedicineDto) => dto.type === 'consultation')
  @IsUUID(undefined, { message: 'Choose the doctor.' })
  doctorId?: string;

  @IsBoolean()
  active!: boolean;
}
