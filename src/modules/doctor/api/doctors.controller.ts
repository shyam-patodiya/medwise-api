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
import {
  RequireAnyPermission,
  RequirePermission,
} from '../../auth/api/require-permission.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { DoctorsService } from '../application/doctors.service.js';
import { CreateDoctorDto } from './dto/create-doctor.dto.js';
import { DoctorItemDto, DoctorsListResultDto } from './dto/doctor-item.dto.js';
import { ListDoctorsDto } from './dto/list-doctors.dto.js';
import { SetDoctorScheduleDto } from './dto/set-doctor-schedule.dto.js';
import { UpdateDoctorDto } from './dto/update-doctor.dto.js';

@ApiTags('doctors')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('doctors')
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @ApiOperation({ summary: 'List doctors, by page' })
  @ApiOkResponse({ type: DoctorsListResultDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @RequireAnyPermission(
    ['opd', 'view'],
    ['billing', 'create'],
    ['catalogue', 'view'],
  )
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListDoctorsDto) {
    return this.doctors.list(auth, query);
  }

  @ApiOperation({ summary: 'Add a doctor' })
  @ApiCreatedResponse({ type: DoctorItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({
    description: 'The registration number is already used',
  })
  @RequirePermission('catalogue', 'create')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateDoctorDto) {
    return this.doctors.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change a doctor' })
  @ApiOkResponse({ type: DoctorItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'The registration number is already used',
  })
  @RequirePermission('catalogue', 'edit')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDoctorDto,
  ) {
    return this.doctors.update(auth, id, dto);
  }

  @ApiOperation({ summary: 'Switch a doctor off or on' })
  @ApiOkResponse({ type: DoctorItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('catalogue', 'edit')
  @Put(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
  ) {
    return this.doctors.setActive(auth, id, dto.active);
  }

  @ApiOperation({
    summary: 'Set the working days and slots of a doctor in this store',
  })
  @ApiOkResponse({ type: DoctorItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequirePermission('opd', 'edit')
  @Put(':id/schedule')
  schedule(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetDoctorScheduleDto,
  ) {
    return this.doctors.setSchedule(auth, id, dto.schedule);
  }
}
