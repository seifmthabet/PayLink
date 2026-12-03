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

// TODO(P2-05): replace with the authenticated admin's id.
const ACTOR_ID: string | null = null;

/**
 * Admin endpoints for the biller catalog (FR-6). HTTP only: validate, call the
 * service, choose the status code.
 *
 * TODO(P2-05): protect this whole controller with the "admin" role guard.
 * Until then these routes are OPEN, so do not expose this build outside your laptop.
 * TODO(global prefix): the "v1/" is written in the path; remove it if the app later sets a global "v1" prefix.
 */
@Controller('v1/admin')
@UsePipes(new StandardSchemaValidationPipe())
export class BillerCatalogAdminController {
  // Explicit @Inject: it does not depend on emitted decorator metadata, which Vitest may not produce.
  constructor(
    @Inject(BillerCatalogService) private readonly catalog: BillerCatalogService,
  ) {}

  /** E-09: 201 on success, 409 if the code exists, 400 if the body is invalid. */
  @Post('billers')
  createBiller(
    @Body({ schema: createBillerSchema }) body: CreateBillerBody,
  ): Promise<Biller> {
    return this.catalog.createBiller(body, ACTOR_ID);
  }

  /** E-10 */
  @Patch('billers/:id')
  updateBiller(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateBillerSchema }) body: UpdateBillerBody,
  ): Promise<Biller> {
    return this.catalog.updateBiller(id, body, ACTOR_ID);
  }

  /** E-11: a POST that creates nothing answers 200, not the default 201. */
  @Post('billers/:id/disable')
  @HttpCode(200)
  disableBiller(
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<Biller> {
    return this.catalog.disableBiller(id, ACTOR_ID);
  }

  /** E-12: a service with its input fields and min/max amounts. */
  @Post('billers/:id/services')
  addService(
    @Param('id', { schema: idSchema }) billerId: string,
    @Body({ schema: createServiceSchema }) body: CreateServiceBody,
  ): Promise<BillerServiceWithFields> {
    return this.catalog.addService(billerId, body, ACTOR_ID);
  }

  /** E-13: edit a service, or disable it with { "isActive": false }. */
  @Patch('services/:id')
  updateService(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateServiceSchema }) body: UpdateServiceBody,
  ): Promise<BillerServiceItem> {
    return this.catalog.updateService(id, body, ACTOR_ID);
  }

  /** New endpoint (add it to the API sheet): add an input field to an existing service. */
  @Post('services/:id/input-fields')
  addInputField(
    @Param('id', { schema: idSchema }) serviceId: string,
    @Body({ schema: createInputFieldSchema }) body: CreateInputFieldBody,
  ): Promise<InputField> {
    return this.catalog.addInputField(serviceId, body, ACTOR_ID);
  }

  /** New endpoint (add it to the API sheet): edit or disable an input field. */
  @Patch('input-fields/:id')
  updateInputField(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateInputFieldSchema }) body: UpdateInputFieldBody,
  ): Promise<InputField> {
    return this.catalog.updateInputField(id, body, ACTOR_ID);
  }
}
