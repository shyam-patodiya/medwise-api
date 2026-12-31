import { IsIn, Matches, MaxLength, ValidateIf } from 'class-validator';
import { Trim } from '../../../../common/dto/text.js';

const TYPES = ['mobile', 'email'] as const;
const CODE = /^\d{6}$/;
const PIN = /^\d{4,6}$/;
const code = { message: 'Enter the 6 digit code.' };
const pin = { message: 'Enter a PIN of digits.' };

export class CodeDto {
  @Matches(CODE, code)
  code!: string;
}

export class ContactDto {
  @IsIn(TYPES)
  type!: 'mobile' | 'email';

  /** A 10 digit mobile number or an email address, as the type says. */
  @Trim()
  @MaxLength(200)
  value!: string;
}

export class StartContactChangeDto extends ContactDto {
  /** The confirmed contact that receives the first code. */
  @IsIn(TYPES)
  currentType!: 'mobile' | 'email';
}

export class ChangeOwnPinDto {
  @Matches(PIN, pin)
  currentPin!: string;

  @Matches(PIN, pin)
  pin!: string;
}

export class InvitationVerifyDto extends ContactDto {
  @Matches(CODE, code)
  code!: string;

  @Matches(PIN, pin)
  pin!: string;
}

export class RecoveryStartDto extends ContactDto {
  /** The request number that the Owner was shown. */
  @Trim()
  @MaxLength(20)
  reference!: string;
}

export class RecoveryVerifyDto {
  @Trim()
  @MaxLength(20)
  reference!: string;

  @Matches(CODE, code)
  code!: string;

  /** The person's own PIN, when they still know it. */
  @ValidateIf((_dto, value) => value !== undefined)
  @Matches(PIN, pin)
  pin?: string;
}

export class RecoveryPinDto {
  @Trim()
  @MaxLength(20)
  reference!: string;

  @Matches(CODE, code)
  code!: string;

  @Matches(PIN, pin)
  newPin!: string;
}

export class ApproveRecoveryDto {
  /** The masked new contact from the list, as the approver checked it. */
  @Trim()
  @MaxLength(200)
  newContact!: string;

  /** How the approver checked for themself who the person is. */
  @Trim()
  @Matches(/^.{5,300}$/s, {
    message: 'Say how you checked who this person is.',
  })
  howChecked!: string;
}
