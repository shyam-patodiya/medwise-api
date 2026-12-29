import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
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
import { RolesService } from '../application/roles.service.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleStatusDto } from './dto/update-role-status.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import { RoleHistoryItemDto } from './dto/role-history-item.dto.js';
import { RoleDetailDto, RoleItemDto } from './dto/role-item.dto.js';

@ApiTags('roles')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @ApiOperation({ summary: 'List the roles of the owner' })
  @ApiOkResponse({ type: [RoleItemDto] })
  @RequirePermission('permission', 'view')
  @Get()
  list(@CurrentAuth() auth: AuthContext) {
    return this.roles.list(auth);
  }

  // Declared before ":id", so the word is not read as an id.
  @ApiOperation({ summary: 'The last 100 changes of roles and permissions' })
  @ApiOkResponse({ type: [RoleHistoryItemDto] })
  @RequirePermission('permission', 'view')
  @Get('history')
  history(@CurrentAuth() auth: AuthContext) {
    return this.roles.history(auth);
  }

  @ApiOperation({ summary: 'One role with its rights' })
  @ApiOkResponse({ type: RoleDetailDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('permission', 'view')
  @Get(':id')
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.roles.get(auth, id);
  }

  @ApiOperation({ summary: 'Add a role as a copy of another' })
  @ApiCreatedResponse({ type: RoleDetailDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @RequirePermission('permission', 'create')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateRoleDto) {
    return this.roles.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change the name or rights of a role' })
  @ApiOkResponse({ type: RoleDetailDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @RequirePermission('permission', 'edit')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.roles.update(auth, id, dto);
  }

  @ApiOperation({ summary: 'Switch a custom role off or on' })
  @ApiOkResponse({ type: RoleDetailDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @RequirePermission('permission', 'edit')
  @Post(':id/status')
  @HttpCode(200)
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleStatusDto,
  ) {
    return this.roles.setActive(auth, id, dto.isActive);
  }
}
