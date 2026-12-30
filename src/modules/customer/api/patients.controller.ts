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
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import {
  RequireAnyPermission,
  RequirePermission,
} from '../../auth/api/require-permission.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { PatientsService } from '../application/patients.service.js';
import { CreatePatientDto } from './dto/create-patient.dto.js';
import { ListPatientsDto } from './dto/list-patients.dto.js';
import {
  PatientItemDto,
  PatientsListResultDto,
} from './dto/patient-item.dto.js';
import { UpdatePatientDto } from './dto/update-patient.dto.js';

@ApiTags('patients')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller('patients')
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @ApiOperation({ summary: 'List patients, by page; search by name or phone' })
  @ApiOkResponse({ type: PatientsListResultDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @RequireAnyPermission(['billing', 'view'], ['opd', 'view'])
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListPatientsDto) {
    return this.patients.list(auth, query);
  }

  @ApiOperation({ summary: 'One patient record' })
  @ApiOkResponse({ type: PatientItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @RequireAnyPermission(['billing', 'view'], ['opd', 'view'])
  @Get(':id')
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.patients.get(auth, id);
  }

  // Whoever books an appointment may add the patient too (OPD-02).
  @ApiOperation({ summary: 'Add a patient' })
  @ApiCreatedResponse({ type: PatientItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({
    description: 'The phone number is already registered',
  })
  @RequireAnyPermission(['billing', 'create'], ['opd', 'create'])
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreatePatientDto) {
    return this.patients.create(auth, dto);
  }

  @ApiOperation({ summary: 'Change a patient' })
  @ApiOkResponse({ type: PatientItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({
    description: 'The phone number is already registered',
  })
  @RequirePermission('billing', 'create')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDto,
  ) {
    return this.patients.update(auth, id, dto);
  }
}
