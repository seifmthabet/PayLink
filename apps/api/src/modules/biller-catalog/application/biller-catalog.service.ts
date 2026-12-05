import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  Biller,
  BillerChanges,
  BillerServiceItem,
  BillerServiceWithFields,
  InputField,
  InputFieldChanges,
  NewBiller,
  NewInputField,
  NewService,
  ServiceChanges,
} from './catalog.types.js';
import {
  BILLER_CATALOG_REPOSITORY,
  type BillerCatalogRepositoryPort,
} from './ports/biller-catalog.repository.port.js';
import {
  CATALOG_AUDIT_PORT,
  type CatalogAuditPort,
} from './ports/catalog-audit.port.js';

/**
 * Admin use cases for the catalog (FR-6).
 *
 * Rules kept here:
 * - nothing is ever deleted: "disable" flips `isActive` (decision D1-046);
 * - a missing target is a 404;
 * - every successful change writes an audit event.
 *
 * Disabling a biller does not touch its services. The public catalog (P2-19) hides
 * services whose biller is disabled, so re-enabling the biller brings them back.
 */
@Injectable()
export class BillerCatalogService {
  constructor(
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly repository: BillerCatalogRepositoryPort,
    @Inject(CATALOG_AUDIT_PORT)
    private readonly audit: CatalogAuditPort,
  ) {}

  async createBiller(input: NewBiller, actorId: string | null): Promise<Biller> {
    const biller = await this.repository.insertBiller(input);
    await this.audit.record({
      action: 'catalog.biller.created',
      entityType: 'biller',
      entityId: biller.id,
      actorId,
      details: { ...input },
    });
    return biller;
  }

  async updateBiller(
    id: string,
    changes: BillerChanges,
    actorId: string | null,
  ): Promise<Biller> {
    const biller = await this.repository.updateBiller(id, changes);
    if (!biller) throw new NotFoundException('Biller not found');
    await this.audit.record({
      action: 'catalog.biller.updated',
      entityType: 'biller',
      entityId: biller.id,
      actorId,
      details: { ...changes },
    });
    return biller;
  }

  /** Safe to call twice: disabling a disabled biller changes nothing. */
  async disableBiller(id: string, actorId: string | null): Promise<Biller> {
    const biller = await this.repository.updateBiller(id, { isActive: false });
    if (!biller) throw new NotFoundException('Biller not found');
    await this.audit.record({
      action: 'catalog.biller.disabled',
      entityType: 'biller',
      entityId: biller.id,
      actorId,
      details: {},
    });
    return biller;
  }

  async addService(
    billerId: string,
    input: NewService,
    actorId: string | null,
  ): Promise<BillerServiceWithFields> {
    const service = await this.repository.insertService(billerId, input);
    if (!service) throw new NotFoundException('Biller not found');
    await this.audit.record({
      action: 'catalog.service.created',
      entityType: 'biller_service',
      entityId: service.id,
      actorId,
      details: { billerId, ...input },
    });
    return service;
  }

  async updateService(
    id: string,
    changes: ServiceChanges,
    actorId: string | null,
  ): Promise<BillerServiceItem> {
    const service = await this.repository.updateService(id, changes);
    if (!service) throw new NotFoundException('Service not found');
    await this.audit.record({
      action: 'catalog.service.updated',
      entityType: 'biller_service',
      entityId: service.id,
      actorId,
      details: { ...changes },
    });
    return service;
  }

  async addInputField(
    serviceId: string,
    input: NewInputField,
    actorId: string | null,
  ): Promise<InputField> {
    const field = await this.repository.insertInputField(serviceId, input);
    if (!field) throw new NotFoundException('Service not found');
    await this.audit.record({
      action: 'catalog.input_field.created',
      entityType: 'input_field',
      entityId: field.id,
      actorId,
      details: { serviceId, ...input },
    });
    return field;
  }

  async updateInputField(
    id: string,
    changes: InputFieldChanges,
    actorId: string | null,
  ): Promise<InputField> {
    const field = await this.repository.updateInputField(id, changes);
    if (!field) throw new NotFoundException('Input field not found');
    await this.audit.record({
      action: 'catalog.input_field.updated',
      entityType: 'input_field',
      entityId: field.id,
      actorId,
      details: { ...changes },
    });
    return field;
  }
}
