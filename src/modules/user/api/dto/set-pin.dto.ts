import { Matches } from 'class-validator';

export class SetPinDto {
  @Matches(/^\d{4,6}$/, { message: 'Enter a PIN of digits.' })
  pin!: string;
}
