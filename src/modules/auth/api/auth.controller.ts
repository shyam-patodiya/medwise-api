import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Post,
  Put,
  Req,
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
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthContext, AuthRequest } from '../application/auth-context.js';
import { SessionService } from '../application/session.service.js';
import { SignInService } from '../application/sign-in.service.js';
import { AllowWhenLocked } from './allow-when-locked.decorator.js';
import { CurrentAuth } from './current-auth.decorator.js';
import { ChangeOwnPinDto } from './dto/account.dto.js';
import { ChooseStoreDto } from './dto/choose-store.dto.js';
import { SetOwnPinDto } from './dto/set-own-pin.dto.js';
import { RequestCodeDto } from './dto/request-code.dto.js';
import { LockCounterDto } from './dto/lock-counter.dto.js';
import { SwitchUserDto } from './dto/switch-user.dto.js';
import { VerifyCodeDto } from './dto/verify-code.dto.js';
import { Public } from './public.decorator.js';
import { CodeSentDto } from './dto/code-sent.dto.js';
import { CounterUserDto } from './dto/counter-user.dto.js';
import {
  SessionResponseDto,
  SignedInResponseDto,
} from './dto/session-response.dto.js';

@ApiTags('auth')
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signIn: SignInService,
    private readonly sessions: SessionService,
  ) {}

  // Open: the person has no session yet.
  @ApiOperation({ summary: 'Send a 6 digit sign-in code by SMS or email' })
  @ApiOkResponse({ type: CodeSentDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @Post('code')
  @HttpCode(200)
  requestCode(@Body() dto: RequestCodeDto) {
    return this.signIn.requestCode(dto);
  }

  // Open: this is the call that creates the session.
  @ApiOperation({ summary: 'Check the code and start a session' })
  @ApiOkResponse({ type: SignedInResponseDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @Public()
  @Post('verify')
  @HttpCode(200)
  verify(@Body() dto: VerifyCodeDto, @Req() request: AuthRequest) {
    return this.signIn.verify(dto, request.ip);
  }

  @ApiOperation({
    summary: 'Who is signed in, the chosen store, and the rights',
  })
  @ApiOkResponse({ type: SessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiBearerAuth()
  @AllowWhenLocked()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.sessions.describe(auth);
  }

  @ApiOperation({ summary: 'End the session' })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiBearerAuth()
  @AllowWhenLocked()
  @Post('signout')
  @HttpCode(204)
  signOut(@CurrentAuth() auth: AuthContext) {
    return this.sessions.revoke(auth.sessionId);
  }

  @ApiOperation({ summary: 'Choose the store to work in' })
  @ApiOkResponse({ type: SessionResponseDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiBearerAuth()
  @Put('store')
  chooseStore(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChooseStoreDto,
    @Req() request: AuthRequest,
  ) {
    return this.sessions.chooseStore(auth, dto.storeId, request.ip);
  }

  @ApiOperation({ summary: 'Lock the counter until someone enters a PIN' })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @ApiBearerAuth()
  @AllowWhenLocked()
  @Post('session/lock')
  @HttpCode(204)
  lock(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: LockCounterDto,
    @Req() request: AuthRequest,
  ) {
    return this.sessions.lock(auth, dto.storeId, request.ip);
  }

  @ApiBearerAuth()
  @ApiOkResponse({ type: SessionResponseDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiConflictResponse({ description: 'The PIN is already set' })
  @Post('pin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set my own PIN, after a sign-in with a code' })
  setOwnPin(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SetOwnPinDto,
    @Ip() ip: string,
  ) {
    return this.signIn.setOwnPin(auth, dto.pin, ip);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change my own PIN with the present one' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnprocessableEntityResponse({ description: 'The present PIN is wrong' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @HttpCode(204)
  @Put('pin')
  changeOwnPin(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangeOwnPinDto,
    @Ip() ip: string,
  ) {
    return this.signIn.changeOwnPin(auth, dto, ip);
  }

  @ApiOperation({ summary: 'People of the store who can switch in by PIN' })
  @ApiOkResponse({ type: [CounterUserDto] })
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiBearerAuth()
  @AllowWhenLocked()
  @Get('counter-users')
  counterUsers(@CurrentAuth() auth: AuthContext) {
    return this.signIn.counterUsers(auth);
  }

  @ApiOperation({ summary: 'Switch the person at the counter by PIN' })
  @ApiOkResponse({ type: SignedInResponseDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnauthorizedResponse({ description: 'Sign in required' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  @ApiBearerAuth()
  @AllowWhenLocked()
  @Post('switch')
  @HttpCode(200)
  switchUser(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SwitchUserDto,
    @Req() request: AuthRequest,
  ) {
    return this.signIn.switchUser(auth, dto, request.ip);
  }
}
