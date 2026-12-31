import { IsUUID, Matches } from 'class-validator';
import { Trim } from '../../../../common/dto/text.js';

export class ApproveInvitationDto {
  /** The invitationId of the user list, as the Owner saw it. */
  @IsUUID()
  invitationId!: string;

  /** How the Owner checked who the person is, their role and stores. */
  @Trim()
  @Matches(/^.{5,300}$/s, {
    message: 'Say how you checked who this person is.',
  })
  howChecked!: string;
}
