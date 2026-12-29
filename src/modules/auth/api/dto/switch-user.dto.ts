import { IsUUID, Matches } from 'class-validator';

export class SwitchUserDto {
  @IsUUID()
  userId!: string;

  @Matches(/^\d{4,8}$/, { message: 'Enter your PIN.' })
  pin!: string;
}
