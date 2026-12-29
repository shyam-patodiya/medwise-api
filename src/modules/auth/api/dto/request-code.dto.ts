import { IsEmail, Matches, ValidateIf } from 'class-validator';

export class RequestCodeDto {
  /** 10-digit mobile number. Send this or email. */
  @ValidateIf((dto: RequestCodeDto) => !dto.email)
  @Matches(/^[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number.' })
  mobile?: string;

  @ValidateIf((dto: RequestCodeDto) => dto.email !== undefined)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string;
}
