import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { PlatformOnly } from '../../auth/api/platform-only.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { TaxNamesService } from '../application/tax-names.service.js';
import { TaxChecksService } from '../application/tax-checks.service.js';
import { ListTaxChecksDto } from './dto/list-tax-checks.dto.js';
import { TaxDecisionDto } from './dto/tax-inputs.dto.js';

import {
  NameChangeDto,
  TaxChecksListDto,
  TaxProfileDto,
} from './dto/tax-replies.dto.js';

@ApiTags('console')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@ApiBadRequestResponse({ description: 'The request is not valid' })
@PlatformOnly()
@Controller('console')
export class TaxChecksController {
  constructor(
    private readonly checks: TaxChecksService,
    private readonly names: TaxNamesService,
  ) {}

  @ApiOperation({
    summary: 'Tax statuses of all accounts, for the evidence check',
  })
  @ApiOkResponse({ type: TaxChecksListDto })
  @Get('tax-checks')
  list(@Query() query: ListTaxChecksDto) {
    return this.checks.list(query);
  }

  @ApiOperation({ summary: 'Put a tax status in use, or send it back' })
  @HttpCode(200)
  @ApiOkResponse({ type: TaxProfileDto })
  @Post('tax-checks/:id/decision')
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TaxDecisionDto,
    @Ip() ip: string,
  ) {
    return this.checks.decide(auth, id, dto, ip);
  }

  @ApiOperation({ summary: 'Changes of a legal name that wait for the check' })
  @ApiOkResponse({ type: [NameChangeDto] })
  @Get('name-checks')
  nameChecks() {
    return this.names.checks();
  }

  @ApiOperation({ summary: 'Accept a change of a legal name, or send it back' })
  @ApiOkResponse({ type: NameChangeDto })
  @HttpCode(200)
  @Post('name-checks/:id/decision')
  decideName(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TaxDecisionDto,
    @Ip() ip: string,
  ) {
    return this.names.decide(auth, id, dto, ip);
  }
}
