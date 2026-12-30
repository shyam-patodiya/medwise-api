import { Matches } from 'class-validator';

export class SetOwnPinDto {
  /** Its length is a store setting. */
  @Matches(/^\d{4,6}$/, { message: 'Enter a PIN of digits.' })
  pin!: string;
}
