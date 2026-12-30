import {
  Body,
  Controller,
  Get,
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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SetActiveDto } from '../../../common/dto/set-active.dto.js';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { RequirePermission } from '../../auth/api/require-permission.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { SuppliersService } from '../application/suppliers.service.js';
import { CreateSupplierDto } from './dto/create-supplier.dto.js';
import { ListSuppliersDto } from './dto/list-suppliers.dto.js';
import {
  SupplierItemDto,
  SuppliersListResultDto,
} from './dto/supplier-item.dto.js';
import { UpdateSupplierDto } from './dto/update-supplier.dto.js';

@ApiTags('suppliers')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @ApiOperation({ summary: 'List suppliers, by page' })
  @ApiOkResponse({ type: SuppliersListResultDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @RequirePermission('purchase', 'view')
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListSuppliersDto) {
    return this.suppliers.list(auth, query);
  }

  @ApiOperation({ summary: 'Add a supplier' })
  @ApiCreatedResponse({ type: SupplierItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({ description: 'The GSTIN is already used' })
  @RequirePermission('purchase', 'create')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateSupplierDto) {
    return this.suppliers.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change a supplier' })
  @ApiOkResponse({ type: SupplierItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'The GSTIN is already used' })
  @RequirePermission('purchase', 'edit')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.suppliers.update(auth, id, dto);
  }

  @ApiOperation({ summary: 'Switch a supplier off or on' })
  @ApiOkResponse({ type: SupplierItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('purchase', 'deactivate')
  @Put(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
  ) {
    return this.suppliers.setActive(auth, id, dto.active);
  }
}
