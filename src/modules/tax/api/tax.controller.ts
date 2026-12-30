import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { OwnerOnly } from '../../auth/api/owner-only.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { TaxService } from '../application/tax.service.js';
import {
  AddEntityDto,
  AddRegistrationDto,
  CloseRegistrationDto,
  SubmitTaxStatusDto,
} from './dto/tax-inputs.dto.js';

@ApiTags('tax')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@ApiBadRequestResponse({ description: 'The request is not valid' })
@ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
@Controller('tax')
export class TaxController {
  constructor(private readonly tax: TaxService) {}

  // Every person of the store may ask whether it can post.
  @ApiOperation({
    summary:
      'Whether bills and money entries can be saved at the chosen store today',
  })
  @Get('posting')
  posting(@CurrentAuth() auth: AuthContext) {
    return this.tax.posting(auth);
  }

  @ApiOperation({
    summary: 'Legal entity, registrations and tax status of the chosen store',
  })
  @OwnerOnly()
  @Get('overview')
  overview(@CurrentAuth() auth: AuthContext) {
    return this.tax.overview(auth);
  }

  @ApiOperation({ summary: 'Add the legal entity of the account' })
  @OwnerOnly()
  @Post('entity')
  addEntity(@CurrentAuth() auth: AuthContext, @Body() dto: AddEntityDto) {
    return this.tax.addEntity(auth, dto.legalName);
  }

  @ApiOperation({ summary: 'Add a GST registration' })
  @OwnerOnly()
  @Post('registrations')
  addRegistration(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: AddRegistrationDto,
  ) {
    return this.tax.addRegistration(auth, dto.gstin);
  }

  @ApiOperation({ summary: 'Close a GST registration' })
  @OwnerOnly()
  @HttpCode(200)
  @Post('registrations/:id/close')
  close(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseRegistrationDto,
  ) {
    return this.tax.closeRegistration(auth, id, dto.reason);
  }

  @ApiOperation({
    summary: 'Send the tax status of the chosen store for checking',
  })
  @OwnerOnly()
  @Post('status')
  submit(@CurrentAuth() auth: AuthContext, @Body() dto: SubmitTaxStatusDto) {
    return this.tax.submit(auth, dto);
  }

  @ApiOperation({ summary: 'Withdraw a status that is not checked yet' })
  @OwnerOnly()
  @HttpCode(204)
  @Post('status/:id/withdraw')
  withdraw(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tax.withdraw(auth, id);
  }
}
