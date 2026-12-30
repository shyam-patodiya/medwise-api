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
import { MedicinesService } from '../application/medicines.service.js';
import { CreateMedicineDto } from './dto/create-medicine.dto.js';
import { ListMedicinesDto } from './dto/list-medicines.dto.js';
import {
  MedicineItemDto,
  MedicinesListResultDto,
} from './dto/medicine-item.dto.js';
import { UpdateMedicineDto } from './dto/update-medicine.dto.js';

@ApiTags('medicines')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('medicines')
export class MedicinesController {
  constructor(private readonly medicines: MedicinesService) {}

  @ApiOperation({
    summary: 'List the catalogue, by page; search by name or barcode',
  })
  @ApiOkResponse({ type: MedicinesListResultDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @RequirePermission('catalogue', 'view')
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListMedicinesDto) {
    return this.medicines.list(auth, query);
  }

  @ApiOperation({ summary: 'Add an item to the catalogue' })
  @ApiCreatedResponse({ type: MedicineItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({ description: 'The item or barcode already exists' })
  @RequirePermission('catalogue', 'create')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateMedicineDto) {
    return this.medicines.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change an item' })
  @ApiOkResponse({ type: MedicineItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'The item or barcode already exists' })
  @RequirePermission('catalogue', 'edit')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMedicineDto,
  ) {
    return this.medicines.update(auth, id, dto);
  }

  @ApiOperation({ summary: 'Switch an item off or on' })
  @ApiOkResponse({ type: MedicineItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('catalogue', 'deactivate')
  @Put(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
  ) {
    return this.medicines.setActive(auth, id, dto.active);
  }
}
