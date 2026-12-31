import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthContext } from '../application/auth-context.js';
import { RecoveryService } from '../application/recovery.service.js';
import { CurrentAuth } from './current-auth.decorator.js';
import {
  OpenRecoveryDto,
  RecoveryStartedDto,
} from './dto/account-replies.dto.js';
import { ApproveRecoveryDto } from './dto/account.dto.js';
import { OwnerOnly } from './owner-only.decorator.js';
import { RequirePermission } from './require-permission.decorator.js';

@ApiTags('account recovery')
@ApiBearerAuth()
@Controller()
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  @ApiOperation({
    summary: 'Start a recovery for a person; gives a request number only',
  })
  @ApiOkResponse({ type: RecoveryStartedDto })
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'The person is not active' })
  @OwnerOnly()
  @HttpCode(200)
  @Post('users/:id/recovery')
  start(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recovery.start(auth, id);
  }

  @ApiOperation({ summary: 'Cancel the recovery of a person' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such record' })
  @OwnerOnly()
  @HttpCode(204)
  @Delete('users/:id/recovery')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recovery.cancel(auth, id);
  }

  @ApiOperation({ summary: 'Open recoveries of the account' })
  @ApiOkResponse({ type: [OpenRecoveryDto] })
  @RequirePermission('users', 'edit')
  @Get('recoveries')
  list(@CurrentAuth() auth: AuthContext) {
    return this.recovery.list(auth);
  }

  @ApiOperation({ summary: 'Approve a recovery as the second person' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'Not allowed' })
  @ApiNotFoundResponse({ description: 'No such record' })
  @ApiConflictResponse({ description: 'Not waiting for an approval' })
  @RequirePermission('users', 'edit')
  @HttpCode(204)
  @Post('recoveries/:id/approve')
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveRecoveryDto,
  ) {
    return this.recovery.approve(auth, id, dto);
  }
}
