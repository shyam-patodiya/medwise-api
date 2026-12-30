import {
  Body,
  Controller,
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
import { OwnerOnly } from '../../auth/api/owner-only.decorator.js';
import { RequirePermission } from '../../auth/api/require-permission.decorator.js';
import { UsersService } from '../application/users.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { SetPinDto } from './dto/set-pin.dto.js';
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

  @ApiOperation({ summary: 'Reset the PIN of a user' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('users', 'edit')
  @Post(':id/pin')
  @HttpCode(204)
  setPin(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPinDto,
  ) {
    return this.users.setPin(auth, id, dto.pin);
  }

  @ApiOperation({ summary: 'Clear the PIN of a pharmacist' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'This person is not a pharmacist' })
  @OwnerOnly()
  @Post(':id/pin/reset')
  @HttpCode(204)
  resetPin(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.resetPin(auth, id);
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
