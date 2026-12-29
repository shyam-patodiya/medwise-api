import { IsIn, IsNotEmpty, Matches, MaxLength } from 'class-validator';
import { Trim } from '../../../../common/dto/text.js';

/** A store ID uses three letters of the city. */
const CITY = /^(?=(?:[^A-Za-z]*[A-Za-z]){3}).+$/;
const STATE = /^[A-Z]{2}$/;

export class CreateStoreDto {
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @Trim()
  @IsNotEmpty()
  @MaxLength(150)
  companyName!: string;

  /** R retail, C clinic, H hospital. */
  @IsIn(['R', 'C', 'H'])
  storeType!: 'R' | 'C' | 'H';

  @Trim()
  @IsNotEmpty()
  @MaxLength(300)
  address!: string;

  @Trim()
  @Matches(CITY, { message: 'Enter the city.' })
  @MaxLength(60)
  city!: string;

  @Matches(STATE, { message: 'Use the two-letter state code, such as MH.' })
  stateCode!: string;
}
