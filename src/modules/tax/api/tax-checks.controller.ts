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
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { PlatformOnly } from '../../auth/api/platform-only.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { TaxChecksService } from '../application/tax-checks.service.js';
import { ListTaxChecksDto } from './dto/list-tax-checks.dto.js';
import { TaxDecisionDto } from './dto/tax-inputs.dto.js';

@ApiTags('console')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@ApiBadRequestResponse({ description: 'The request is not valid' })
@PlatformOnly()
@Controller('console/tax-checks')
export class TaxChecksController {
  constructor(private readonly checks: TaxChecksService) {}

  @ApiOperation({
    summary: 'Tax statuses of all accounts, for the evidence check',
  })
  @Get()
  list(@Query() query: ListTaxChecksDto) {
    return this.checks.list(query);
  }

  @ApiOperation({ summary: 'Put a tax status in use, or send it back' })
  @HttpCode(200)
  @Post(':id/decision')
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TaxDecisionDto,
    @Ip() ip: string,
  ) {
    return this.checks.decide(auth, id, dto, ip);
  }
}
