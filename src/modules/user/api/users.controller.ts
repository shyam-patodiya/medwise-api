import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { RequirePermission } from '../../auth/api/require-permission.decorator.js';
import { UsersService } from '../application/users.service.js';
import { ApproveInvitationDto } from './dto/approve-invitation.dto.js';
import { OwnerOnly } from '../../auth/api/owner-only.decorator.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { UserItemDto, UsersListResultDto } from './dto/user-item.dto.js';

@ApiTags('users')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @ApiOperation({ summary: 'List the users of the store, by cursor' })
  @ApiOkResponse({ type: UsersListResultDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @RequirePermission('users', 'view')
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListUsersDto) {
    return this.users.list(auth, query);
  }

  @ApiOperation({ summary: 'Add a user with a role and stores' })
  @ApiCreatedResponse({ type: UserItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @RequirePermission('users', 'create')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateUserDto) {
    return this.users.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change a user, their role or stores' })
  @ApiOkResponse({ type: UserItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @RequirePermission('users', 'edit')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.users.update(auth, id, dto);
  }

  @ApiOperation({ summary: 'Refused: nobody chooses the PIN of a person' })
  @ApiForbiddenResponse({ description: 'Always; the attempt is logged' })
  @RequirePermission('users', 'edit')
  @Post(':id/pin')
  setPin(@CurrentAuth() auth: AuthContext) {
    return this.users.refusePin(auth);
  }

  @ApiOperation({ summary: 'Clear a PIN, so the person sets a new one' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('users', 'edit')
  @Post(':id/pin/reset')
  @HttpCode(204)
  resetPin(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.resetPin(auth, id);
  }

  @ApiOperation({
    summary: 'Open an invitation again; its contacts stay as they are',
  })
  @ApiOkResponse({ type: UserItemDto })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'No open invitation' })
  @RequirePermission('users', 'create')
  @HttpCode(200)
  @Post(':id/invitation')
  invite(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.invite(auth, id);
  }

  @ApiOperation({ summary: 'Correct an invitation that was never used' })
  @ApiOkResponse({ type: UserItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'Not open, changed by someone else, or contact in use',
  })
  @RequirePermission('users', 'create')
  @Put(':id/invitation')
  correct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.users.correct(auth, id, dto);
  }

  @ApiOperation({
    summary: 'Owner: approve an invitation made by another person',
  })
  @ApiOkResponse({ type: UserItemDto })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'Changed or not waiting' })
  @OwnerOnly()
  @HttpCode(200)
  @Post(':id/invitation/approve')
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveInvitationDto,
  ) {
    return this.users.approve(auth, id, dto);
  }

  @ApiOperation({ summary: 'Cancel an invitation' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'No open invitation' })
  @RequirePermission('users', 'create')
  @HttpCode(204)
  @Delete(':id/invitation')
  cancelInvitation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.cancelInvitation(auth, id);
  }

  @ApiOperation({ summary: 'Enable or disable a user' })
  @ApiOkResponse({ type: UserItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @RequirePermission('users', 'deactivate')
  @Post(':id/status')
  @HttpCode(200)
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.users.setStatus(auth, id, dto.status);
  }
}
