import { Controller, Get, Header, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { OwnerOnly } from '../../auth/api/owner-only.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { AuditLogService } from '../application/audit-log.service.js';
import { AuditListResultDto } from './dto/audit-item.dto.js';
import { ListAuditLogDto } from './dto/list-audit-log.dto.js';

// Entries are written by the server alone, so there is no route that adds one.
@ApiTags('audit')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@ApiBadRequestResponse({ description: 'The request is not valid' })
@OwnerOnly()
@Controller('audit-log')
export class AuditLogController {
  constructor(private readonly log: AuditLogService) {}

  @ApiOperation({ summary: 'The audit log of the owner, newest first' })
  @ApiOkResponse({ type: AuditListResultDto })
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListAuditLogDto) {
    return this.log.list(auth, query);
  }

  @ApiOperation({ summary: 'The filtered log as a CSV file' })
  @ApiProduces('text/csv')
  @ApiOkResponse({ type: String })
  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="audit-log.csv"')
  export(@CurrentAuth() auth: AuthContext, @Query() query: ListAuditLogDto) {
    return this.log.export(auth, query);
  }
}
