import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../../../common/dto/text.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = { message: 'Enter the date as YYYY-MM-DD.' };

export class AddEntityDto {
  @Trim()
  @MinLength(3, { message: 'Enter the legal name.' })
  @MaxLength(200)
  legalName!: string;
}

export class AddRegistrationDto {
  @Trim()
  @IsNotEmpty({ message: 'Enter the GSTIN.' })
  @MaxLength(15)
  gstin!: string;
}

export class CloseRegistrationDto {
  @Trim()
  @IsNotEmpty({ message: 'Enter a reason.' })
  @MaxLength(200)
  reason!: string;
}

export class TaxEvidenceDto {
  @IsIn(['certificate', 'adviser', 'other'])
  kind!: 'certificate' | 'adviser' | 'other';

  @Trim()
  @IsNotEmpty({ message: 'Enter the number or reference of the document.' })
  @MaxLength(100)
  reference!: string;

  @Matches(DAY, day)
  date!: string;

  /** A picture of the document as a data address. May be empty. */
  @IsString()
  @MaxLength(320_000, {
    message: 'The picture is too large. Keep it under 230 KB.',
  })
  @Matches(
    /^$|^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/,
    { message: 'Add a PNG, JPEG, WebP or PDF file.' },
  )
  scan!: string;
}

export class AdviserDto {
  @Trim()
  @IsNotEmpty({ message: 'Enter the name of the CA or adviser.' })
  @MaxLength(100)
  name!: string;

  @Trim()
  @IsNotEmpty({ message: 'Enter the membership number.' })
  @MaxLength(40)
  membershipNo!: string;

  @Matches(DAY, day)
  date!: string;

  @Trim()
  @IsString()
  @MaxLength(100)
  reference!: string;
}

export class SubmitTaxStatusDto {
  @IsIn(['registered', 'unregistered'])
  status!: 'registered' | 'unregistered';

  @IsOptional()
  @IsUUID()
  gstRegistrationId?: string | null;

  @Matches(DAY, day)
  from!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => TaxEvidenceDto)
  evidence!: TaxEvidenceDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AdviserDto)
  adviser?: AdviserDto | null;

  @Trim()
  @IsString()
  @MaxLength(300)
  note!: string;
}

export class RequestNameDto {
  @Trim()
  @MinLength(3, { message: 'Enter the new legal name.' })
  @MaxLength(200)
  legalName!: string;

  @Matches(DAY, day)
  effectiveFrom!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => TaxEvidenceDto)
  evidence!: TaxEvidenceDto;

  /** The PAN did not change. */
  @IsBoolean()
  samePan!: boolean;

  @Trim()
  @IsString()
  @MaxLength(300)
  note!: string;
}

export class GstVerificationDto {
  @IsIn(['portal', 'other'])
  source!: 'portal' | 'other';

  @Trim()
  @IsString()
  @MaxLength(100)
  sourceName!: string;

  @Matches(DAY, day)
  checkedOn!: string;

  @Trim()
  @IsNotEmpty({ message: 'Enter the legal name shown there.' })
  @MaxLength(200)
  legalName!: string;

  @Trim()
  @IsString()
  @MaxLength(200)
  tradeName!: string;

  @IsIn(['active', 'suspended', 'cancelled', 'other'])
  state!: 'active' | 'suspended' | 'cancelled' | 'other';

  @Trim()
  @IsString()
  @MaxLength(2)
  stateCode!: string;

  @Matches(DAY, day)
  effectiveFrom!: string;
}

export class TaxDecisionDto {
  @IsBoolean()
  ok!: boolean;

  @IsBoolean()
  complete!: boolean;

  @Trim()
  @IsString()
  @MaxLength(300)
  note!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GstVerificationDto)
  verification?: GstVerificationDto | null;
}
