import { Matches } from 'class-validator';
import { RequestCodeDto } from './request-code.dto.js';

export class VerifyCodeDto extends RequestCodeDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code.' })
  code!: string;
}
