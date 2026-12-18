import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

/**
 * Admin endpoints for the biller catalog (FR-6). HTTP only: validate, call the
 * service, choose the status code.
 *
 * TODO(global prefix): the "v1/" is written in the path; remove it if the app later sets a global "v1" prefix.
 */
@ApiTags('Admin', 'Billers')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin')
@UsePipes(createRequestValidationPipe())
export class BillerCatalogAdminController {
  // Explicit @Inject: it does not depend on emitted decorator metadata, which Vitest may not produce.
  constructor(
    @Inject(BillerCatalogService)
    private readonly catalog: BillerCatalogService,
  ) {}

  /** E-09: 201 on success, 409 if the code exists, 400 if the body is invalid. */
  @ApiOperation({
    operationId: 'createBiller',
    summary: 'Create a biller',
  })
  @Post('billers')
  createBiller(
    @Body({ schema: createBillerSchema }) body: CreateBillerBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Biller> {
    const { reason, ...input } = body;
    return this.catalog.createBiller(input, user.id, reason);
  }

  /** E-10 */
  @ApiOperation({
    operationId: 'updateBiller',
    summary: 'Update or toggle a biller',
  })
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
  @ApiOperation({
    operationId: 'disableBiller',
    summary: 'Disable a biller',
  })
  @Post('billers/:id/disable')
  @HttpCode(200)
  disableBiller(
    @Param('id', { schema: idSchema }) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Biller> {
    return this.catalog.disableBiller(id, user.id);
  }

  /** E-12: a service with its input fields and min/max amounts. */
  @ApiOperation({
    operationId: 'addBillerService',
    summary: 'Add a service to a biller',
  })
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
  @ApiOperation({
    operationId: 'updateBillerService',
    summary: 'Update or disable a biller service',
  })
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
  @ApiOperation({
    operationId: 'addServiceInputField',
    summary: 'Add an input field to an existing service',
  })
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
  @ApiOperation({
    operationId: 'updateInputField',
    summary: 'Update or disable a service input field',
  })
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
