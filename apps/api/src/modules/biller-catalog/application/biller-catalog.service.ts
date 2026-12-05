import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import { Biller as BillerEntity } from '../domain/biller.js';
import { BillerService as BillerServiceEntity } from '../domain/biller-service.js';
import { InputField as InputFieldEntity } from '../domain/input-field.js';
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
  type BillerCatalogRepositoryPort,
} from './ports/biller-catalog.repository.port.js';
import { type CatalogAuditPort } from './ports/catalog-audit.port.js';

/**
 * Admin use cases for the catalog (FR-6).
 *
 * Rules kept here:
 * - nothing is ever deleted: "disable" flips `isActive` (decision D1-046);
 * - a missing target is a not-found domain error;
 * - every successful change writes an audit event.
 *
 * Disabling a biller does not touch its services. The public catalog (P2-19) hides
 * services whose biller is disabled, so re-enabling the biller brings them back.
 *
 * This class is a plain TypeScript class: the Nest module wires its dependencies,
 * so the use cases can also run from a queue worker or a CLI without Nest's HTTP
 * exception types.
 */
export class BillerCatalogService {
  constructor(
    private readonly repository: BillerCatalogRepositoryPort,
    private readonly audit: CatalogAuditPort,
  ) {}

  async createBiller(input: NewBiller, actorId: string | null): Promise<Biller> {
    const validated = BillerEntity.validateNew(input);
    const biller = await this.repository.insertBiller(validated);
    await this.audit.record({
      action: 'catalog.biller.created',
      entityType: 'biller',
      entityId: biller.id,
      actorId,
      details: { ...validated },
    });
    return biller;
  }

  async updateBiller(
    id: string,
    changes: BillerChanges,
    actorId: string | null,
  ): Promise<Biller> {
    const validated = BillerEntity.validateChanges(changes);
    const biller = await this.repository.updateBiller(id, validated);
    if (!biller) throw notFoundBiller(id);
    await this.audit.record({
      action: 'catalog.biller.updated',
      entityType: 'biller',
      entityId: biller.id,
      actorId,
      details: { ...validated },
    });
    return biller;
  }

  /** Safe to call twice: disabling a disabled biller changes nothing. */
  async disableBiller(id: string, actorId: string | null): Promise<Biller> {
    const biller = await this.repository.updateBiller(id, { isActive: false });
    if (!biller) throw notFoundBiller(id);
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
    const validated = BillerServiceEntity.validateNew(input);
    const service = await this.repository.insertService(billerId, validated);
    if (!service) throw notFoundBiller(billerId);
    await this.audit.record({
      action: 'catalog.service.created',
      entityType: 'biller_service',
      entityId: service.id,
      actorId,
      details: { billerId, ...validated },
    });
    return service;
  }

  async updateService(
    id: string,
    changes: ServiceChanges,
    actorId: string | null,
  ): Promise<BillerServiceItem> {
    const current = await this.repository.findServiceById(id);
    if (!current) throw notFoundService(id);

    const validated = BillerServiceEntity.validateChanges(changes, current);
    const service = await this.repository.updateService(id, validated);
    if (!service) throw notFoundService(id);
    await this.audit.record({
      action: 'catalog.service.updated',
      entityType: 'biller_service',
      entityId: service.id,
      actorId,
      details: { ...validated },
    });
    return service;
  }

  async addInputField(
    serviceId: string,
    input: NewInputField,
    actorId: string | null,
  ): Promise<InputField> {
    const validated = InputFieldEntity.validateNew(input);
    const field = await this.repository.insertInputField(serviceId, validated);
    if (!field) throw notFoundService(serviceId);
    await this.audit.record({
      action: 'catalog.input_field.created',
      entityType: 'input_field',
      entityId: field.id,
      actorId,
      details: { serviceId, ...validated },
    });
    return field;
  }

  async updateInputField(
    id: string,
    changes: InputFieldChanges,
    actorId: string | null,
  ): Promise<InputField> {
    const validated = InputFieldEntity.validateChanges(changes);
    const field = await this.repository.updateInputField(id, validated);
    if (!field) {
      throw new EntityNotFoundError(
        'Input field not found',
        'CATALOG_INPUT_FIELD_NOT_FOUND',
        { id },
      );
    }
    await this.audit.record({
      action: 'catalog.input_field.updated',
      entityType: 'input_field',
      entityId: field.id,
      actorId,
      details: { ...validated },
    });
    return field;
  }
}

function notFoundBiller(id: string): EntityNotFoundError {
  return new EntityNotFoundError('Biller not found', 'CATALOG_BILLER_NOT_FOUND', {
    id,
  });
}

function notFoundService(id: string): EntityNotFoundError {
  return new EntityNotFoundError(
    'Service not found',
    'CATALOG_SERVICE_NOT_FOUND',
    { id },
  );
}
