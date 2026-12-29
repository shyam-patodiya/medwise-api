import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Optional, Trim, TrimToNull } from '../../../../common/dto/text.js';

/** A store ID uses three letters of the city. */
const CITY = /^(?=(?:[^A-Za-z]*[A-Za-z]){3}).+$/;
const STATE = /^[A-Z]{2}$/;
/** A data URL of a PNG, JPEG or WebP picture. */
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** 200 KB of picture, written as base64 with its prefix. */
const PICTURE_CHARS = Math.ceil((200 * 1024) / 3) * 4 + 32;

export class UpdateStoreDto {
  @Optional()
  @Trim()
  @IsNotEmpty()
  @MaxLength(150)
  companyName?: string;

  @Optional()
  @Trim()
  @Matches(CITY, { message: 'Enter the city.' })
  @MaxLength(60)
  city?: string;

  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @MaxLength(60)
  district?: string | null;

  @Optional()
  @Matches(STATE, { message: 'Use the two-letter state code, such as MH.' })
  stateCode?: string;

  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @IsDateString({ strict: true })
  openedOn?: string | null;

  @Optional()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @Optional()
  @Trim()
  @IsNotEmpty()
  @MaxLength(300)
  address?: string;

  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @Matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/, {
    message: 'GSTIN format is not valid.',
  })
  gstin?: string | null;

  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @Matches(/^[0-9+ -]{6,20}$/, { message: 'Enter a valid phone number.' })
  phone?: string | null;

  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @MaxLength(60)
  drugLicenceNo?: string | null;

  /** Further drug licence numbers, separated by commas. */
  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @MaxLength(200)
  otherLicenceNos?: string | null;

  /** Printed on bills. null or empty removes it. */
  @TrimToNull()
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @Matches(PICTURE, { message: 'Use a PNG, JPEG or WebP picture.' })
  @MaxLength(PICTURE_CHARS, { message: 'Use a picture of up to 200 KB.' })
  logo?: string | null;

  @IsInt()
  rowVersion!: number;
}
