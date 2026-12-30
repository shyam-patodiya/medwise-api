import { Body, Controller, Get, Post, Put } from '@nestjs/common';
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
import { BeforeAnyStore } from '../../auth/api/before-any-store.decorator.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { CurrentAuth } from '../../auth/api/current-auth.decorator.js';
import { OwnerOnly } from '../../auth/api/owner-only.decorator.js';
import { StoresService } from '../application/stores.service.js';
import { CreateStoreDto } from './dto/create-store.dto.js';
import { UpdateAccountSettingsDto } from './dto/update-account-settings.dto.js';
import { UpdateLabelsDto } from './dto/update-labels.dto.js';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto.js';
import { UpdateStoreDto } from './dto/update-store.dto.js';
import { AccountSettingsItemDto } from './dto/account-settings-item.dto.js';
import { LabelsItemDto } from './dto/labels-item.dto.js';
import { StoreItemDto } from './dto/store-item.dto.js';
import { StoreSettingsItemDto } from './dto/store-settings-item.dto.js';

@ApiTags('store')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Sign in required' })
@ApiForbiddenResponse({ description: 'Not allowed' })
@Controller()
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @OwnerOnly()
  @ApiOperation({ summary: 'Add a store, up to the limit of the plan' })
  @ApiCreatedResponse({ type: StoreItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiUnprocessableEntityResponse({ description: 'A business rule refuses it' })
  @BeforeAnyStore()
  @Post('stores')
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateStoreDto) {
    return this.stores.create(auth, dto);
  }

  @ApiOperation({ summary: 'Switches that apply to every store' })
  @ApiOkResponse({ type: AccountSettingsItemDto })
  @Get('account/settings')
  accountSettings(@CurrentAuth() auth: AuthContext) {
    return this.stores.accountSettings(auth);
  }

  @OwnerOnly()
  @ApiOperation({ summary: 'Change the switches of the account' })
  @ApiOkResponse({ type: AccountSettingsItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @Put('account/settings')
  updateAccountSettings(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateAccountSettingsDto,
  ) {
    return this.stores.updateAccountSettings(auth, dto);
  }

  @ApiOperation({ summary: 'Profile of the chosen store' })
  @ApiOkResponse({ type: StoreItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @Get('store')
  profile(@CurrentAuth() auth: AuthContext) {
    return this.stores.profile(auth);
  }

  @OwnerOnly()
  @ApiOperation({ summary: 'Change the profile of the chosen store' })
  @ApiOkResponse({ type: StoreItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @Put('store')
  updateProfile(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateStoreDto) {
    return this.stores.updateProfile(auth, dto);
  }

  @ApiOperation({ summary: 'Settings of the chosen store' })
  @ApiOkResponse({ type: StoreSettingsItemDto })
  @ApiNotFoundResponse({ description: 'No such record' })
  @Get('store/settings')
  settings(@CurrentAuth() auth: AuthContext) {
    return this.stores.settings(auth);
  }

  @OwnerOnly()
  @ApiOperation({ summary: 'Change the settings of the chosen store' })
  @ApiOkResponse({ type: StoreSettingsItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @ApiConflictResponse({
    description: 'Already used, or changed by someone else',
  })
  @Put('store/settings')
  updateSettings(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateStoreSettingsDto,
  ) {
    return this.stores.updateSettings(auth, dto);
  }

  @OwnerOnly()
  @ApiOperation({ summary: 'Change the words shown for modules and roles' })
  @ApiOkResponse({ type: LabelsItemDto })
  @ApiBadRequestResponse({ description: 'The request is not valid' })
  @Put('labels')
  updateLabels(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateLabelsDto) {
    return this.stores.updateLabels(auth, dto.labels);
  }
}
