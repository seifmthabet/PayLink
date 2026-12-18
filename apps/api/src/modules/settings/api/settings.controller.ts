import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import {
  SettingsService,
  type SettingList,
  type SettingView,
} from '../application/settings.service.js';
import {
  settingKeySchema,
  updateSettingSchema,
  type UpdateSettingBody,
} from './settings.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Admin', 'Settings')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin/settings')
@UsePipes(createRequestValidationPipe())
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @ApiOperation({
    operationId: 'getSettings',
    summary: 'List system settings',
  })
  @Get()
  list(): Promise<SettingList> {
    return this.settings.list();
  }

  @ApiOperation({
    operationId: 'updateSetting',
    summary: 'Update a system setting',
  })
  @Put(':key')
  update(
    @Param('key', { schema: settingKeySchema }) key: string,
    @Body({ schema: updateSettingSchema }) body: UpdateSettingBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SettingView> {
    return this.settings.update(key, body.value, user.id);
  }
}
