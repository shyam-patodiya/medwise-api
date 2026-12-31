import {
  Body,
  Controller,
  HttpCode,
  Ip,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { InvitationService } from '../application/invitation.service.js';
import { RecoveryService } from '../application/recovery.service.js';
import { RecoveryResultDto, SentToDto } from './dto/account-replies.dto.js';
import {
  ContactDto,
  InvitationVerifyDto,
  RecoveryPinDto,
  RecoveryStartDto,
  RecoveryVerifyDto,
} from './dto/account.dto.js';
import { CodeSentDto } from './dto/code-sent.dto.js';
import { Public } from './public.decorator.js';

/**
 * Open on purpose: the person cannot sign in yet. Each step needs a one-time code,
 * an invitation or a request number, and is limited.
 */
@ApiTags('invitation and recovery')
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AccessRequestController {
  constructor(
    private readonly invitations: InvitationService,
    private readonly recovery: RecoveryService,
  ) {}

  @ApiOperation({ summary: 'Invited person: send a code to my contact' })
  @ApiOkResponse({ type: CodeSentDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @HttpCode(200)
  @Post('invitation/start')
  invitationStart(@Body() dto: ContactDto) {
    return this.invitations.start(dto);
  }

  @ApiOperation({
    summary: 'Invited person: confirm the contact and set a PIN',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnprocessableEntityResponse({
    description: 'Wrong code or no invitation',
  })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @HttpCode(204)
  @Post('invitation/verify')
  invitationVerify(@Body() dto: InvitationVerifyDto, @Ip() ip: string) {
    return this.invitations.verify(dto, ip);
  }

  @ApiOperation({ summary: 'Recovery: send a code to my new contact' })
  @ApiOkResponse({ type: SentToDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnprocessableEntityResponse({ description: 'No such open recovery' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @HttpCode(200)
  @Post('recovery/start')
  recoveryStart(@Body() dto: RecoveryStartDto, @Ip() ip: string) {
    return this.recovery.contact(dto, ip);
  }

  @ApiOperation({
    summary: 'Recovery: check the code; with my PIN it completes',
  })
  @ApiOkResponse({ type: RecoveryResultDto })
  @ApiUnprocessableEntityResponse({ description: 'Wrong code or PIN' })
  @ApiConflictResponse({ description: 'The contact is in use' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @HttpCode(200)
  @Post('recovery/verify')
  recoveryVerify(@Body() dto: RecoveryVerifyDto, @Ip() ip: string) {
    return this.recovery.verify(dto, ip);
  }

  @ApiOperation({ summary: 'Recovery: after the approval, set a new PIN' })
  @ApiOkResponse({ type: RecoveryResultDto })
  @ApiUnprocessableEntityResponse({ description: 'Wrong code' })
  @ApiConflictResponse({ description: 'Not approved yet' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @HttpCode(200)
  @Post('recovery/pin')
  recoveryPin(@Body() dto: RecoveryPinDto, @Ip() ip: string) {
    return this.recovery.setPin(dto, ip);
  }
}
