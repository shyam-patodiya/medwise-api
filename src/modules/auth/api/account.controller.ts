import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthContext } from '../application/auth-context.js';
import { ContactChangeService } from '../application/contact-change.service.js';
import { CurrentAuth } from './current-auth.decorator.js';
import {
  ContactChangeStartedDto,
  ContactViewDto,
  SentToDto,
} from './dto/account-replies.dto.js';
import { CodeDto, StartContactChangeDto } from './dto/account.dto.js';

/** My own sign-in contacts. No route takes a user id (DEC-53). */
@ApiTags('my sign-in')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AccountController {
  constructor(private readonly changes: ContactChangeService) {}

  @ApiOperation({ summary: 'My sign-in contacts, masked' })
  @ApiOkResponse({ type: [ContactViewDto] })
  @Get('contacts')
  contacts(@CurrentAuth() auth: AuthContext) {
    return this.changes.contacts(auth);
  }

  @ApiOperation({ summary: 'Start a change: a code goes to a current contact' })
  @ApiOkResponse({ type: ContactChangeStartedDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiForbiddenResponse({ description: 'Sign in with a code first' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @HttpCode(200)
  @Post('contact-change')
  start(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: StartContactChangeDto,
    @Ip() ip: string,
  ) {
    return this.changes.start(auth, dto, ip);
  }

  @ApiOperation({
    summary: 'Check the first code: a code goes to the new contact',
  })
  @ApiOkResponse({ type: SentToDto })
  @ApiConflictResponse({ description: 'The request is not open' })
  @ApiUnprocessableEntityResponse({ description: 'Wrong or expired code' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @HttpCode(200)
  @Post('contact-change/:id/verify-current')
  verifyCurrent(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CodeDto,
  ) {
    return this.changes.verifyCurrent(auth, id, dto.code);
  }

  @ApiOperation({
    summary: 'Check the second code and change the contact; all sessions end',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Not open, or the contact is in use' })
  @ApiUnprocessableEntityResponse({ description: 'Wrong or expired code' })
  @HttpCode(204)
  @Post('contact-change/:id/verify-new')
  verifyNew(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CodeDto,
    @Ip() ip: string,
  ) {
    return this.changes.verifyNew(auth, id, dto.code, ip);
  }

  @ApiOperation({ summary: 'Cancel my contact change' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'The request is not open' })
  @HttpCode(204)
  @Delete('contact-change/:id')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.changes.cancel(auth, id);
  }
}
