import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { BillerCatalogService } from '../application/biller-catalog.service.js';
import type {
  Biller,
  BillerServiceItem,
  BillerServiceWithFields,
  InputField,
} from '../application/catalog.types.js';
import {
  createBillerSchema,
  createInputFieldSchema,
  createServiceSchema,
  idSchema,
  updateBillerSchema,
  updateInputFieldSchema,
  updateServiceSchema,
  type CreateBillerBody,
  type CreateInputFieldBody,
  type CreateServiceBody,
  type UpdateBillerBody,
  type UpdateInputFieldBody,
  type UpdateServiceBody,
} from './catalog.schemas.js';

/**
 * Admin endpoints for the biller catalog (FR-6). HTTP only: validate, call the
 * service, choose the status code.
 *
 * TODO(global prefix): the "v1/" is written in the path; remove it if the app later sets a global "v1" prefix.
 */
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin')
@UsePipes(new StandardSchemaValidationPipe())
export class BillerCatalogAdminController {
  // Explicit @Inject: it does not depend on emitted decorator metadata, which Vitest may not produce.
  constructor(
    @Inject(BillerCatalogService)
    private readonly catalog: BillerCatalogService,
  ) {}

  /** E-09: 201 on success, 409 if the code exists, 400 if the body is invalid. */
  @Post('billers')
  createBiller(
    @Body({ schema: createBillerSchema }) body: CreateBillerBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Biller> {
    const { reason, ...input } = body;
    return this.catalog.createBiller(input, user.id, reason);
  }

  /** E-10 */
  @Patch('billers/:id')
  updateBiller(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateBillerSchema }) body: UpdateBillerBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Biller> {
    const { reason, ...changes } = body;
    return this.catalog.updateBiller(id, changes, user.id, reason);
  }

  /** E-11: a POST that creates nothing answers 200, not the default 201. */
  @Post('billers/:id/disable')
  @HttpCode(200)
  disableBiller(
    @Param('id', { schema: idSchema }) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Biller> {
    return this.catalog.disableBiller(id, user.id);
  }

  /** E-12: a service with its input fields and min/max amounts. */
  @Post('billers/:id/services')
  addService(
    @Param('id', { schema: idSchema }) billerId: string,
    @Body({ schema: createServiceSchema }) body: CreateServiceBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BillerServiceWithFields> {
    const { reason, inputFields, ...serviceInput } = body;
    return this.catalog.addService(
      billerId,
      {
        ...serviceInput,
        inputFields: inputFields.map(({ reason: _fieldReason, ...field }) => field),
      },
      user.id,
      reason,
    );
  }

  /** E-13: edit a service, or disable it with { "isActive": false }. */
  @Patch('services/:id')
  updateService(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateServiceSchema }) body: UpdateServiceBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BillerServiceItem> {
    const { reason, ...changes } = body;
    return this.catalog.updateService(id, changes, user.id, reason);
  }

  /** New endpoint (add it to the API sheet): add an input field to an existing service. */
  @Post('services/:id/input-fields')
  addInputField(
    @Param('id', { schema: idSchema }) serviceId: string,
    @Body({ schema: createInputFieldSchema }) body: CreateInputFieldBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<InputField> {
    const { reason, ...input } = body;
    return this.catalog.addInputField(serviceId, input, user.id, reason);
  }

  /** New endpoint (add it to the API sheet): edit or disable an input field. */
  @Patch('input-fields/:id')
  updateInputField(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateInputFieldSchema }) body: UpdateInputFieldBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<InputField> {
    const { reason, ...changes } = body;
    return this.catalog.updateInputField(id, changes, user.id, reason);
  }
}
