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
import type { CatalogTransactionPort } from './ports/catalog-transaction.port.js';

/**
 * Admin use cases for the catalog (FR-6).
 *
 * Rules kept here:
 * - nothing is ever deleted: "disable" flips `isActive` (decision D1-046);
 * - a missing target is a not-found domain error;
 * - every successful change writes an audit event in the same transaction.
 *
 * Disabling a biller does not touch its services. The public catalog (P2-19) hides
 * services whose biller is disabled, so re-enabling the biller brings them back.
 *
 * This class is a plain TypeScript class: the Nest module wires its dependencies,
 * so the use cases can also run from a queue worker or a CLI without Nest's HTTP
 * exception types.
 */
export class BillerCatalogService {
  constructor(private readonly transaction: CatalogTransactionPort) {}

  createBiller(
    input: NewBiller,
    actorId: string | null,
    reason?: string | null,
  ): Promise<Biller> {
    const validated = BillerEntity.validateNew(input);

    return this.transaction.run(async ({ repository, audit }) => {
      const biller = await repository.insertBiller(validated);
      await audit.record({
        action: 'catalog.biller.created',
        entityType: 'biller',
        entityId: biller.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { ...validated },
      });
      return biller;
    });
  }

  updateBiller(
    id: string,
    changes: BillerChanges,
    actorId: string | null,
    reason?: string | null,
  ): Promise<Biller> {
    const validated = BillerEntity.validateChanges(changes);

    return this.transaction.run(async ({ repository, audit }) => {
      const biller = await repository.updateBiller(id, validated);
      if (!biller) throw notFoundBiller(id);
      await audit.record({
        action: 'catalog.biller.updated',
        entityType: 'biller',
        entityId: biller.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { ...validated },
      });
      return biller;
    });
  }

  /** Safe to call twice: disabling a disabled biller changes nothing. */
  disableBiller(
    id: string,
    actorId: string | null,
    reason?: string | null,
  ): Promise<Biller> {
    return this.transaction.run(async ({ repository, audit }) => {
      const biller = await repository.updateBiller(id, { isActive: false });
      if (!biller) throw notFoundBiller(id);
      await audit.record({
        action: 'catalog.biller.disabled',
        entityType: 'biller',
        entityId: biller.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: {},
      });
      return biller;
    });
  }

  addService(
    billerId: string,
    input: NewService,
    actorId: string | null,
    reason?: string | null,
  ): Promise<BillerServiceWithFields> {
    const validated = BillerServiceEntity.validateNew(input);

    return this.transaction.run(async ({ repository, audit }) => {
      const service = await repository.insertService(billerId, validated);
      if (!service) throw notFoundBiller(billerId);
      await audit.record({
        action: 'catalog.service.created',
        entityType: 'biller_service',
        entityId: service.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { billerId, ...validated },
      });
      return service;
    });
  }

  updateService(
    id: string,
    changes: ServiceChanges,
    actorId: string | null,
    reason?: string | null,
  ): Promise<BillerServiceItem> {
    return this.transaction.run(async ({ repository, audit }) => {
      const current = await repository.findServiceById(id);
      if (!current) throw notFoundService(id);

      const validated = BillerServiceEntity.validateChanges(changes, current);
      const service = await repository.updateService(id, validated);
      if (!service) throw notFoundService(id);
      await audit.record({
        action: 'catalog.service.updated',
        entityType: 'biller_service',
        entityId: service.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { ...validated },
      });
      return service;
    });
  }

  addInputField(
    serviceId: string,
    input: NewInputField,
    actorId: string | null,
    reason?: string | null,
  ): Promise<InputField> {
    const validated = InputFieldEntity.validateNew(input);

    return this.transaction.run(async ({ repository, audit }) => {
      const field = await repository.insertInputField(serviceId, validated);
      if (!field) throw notFoundService(serviceId);
      await audit.record({
        action: 'catalog.input_field.created',
        entityType: 'input_field',
        entityId: field.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { serviceId, ...validated },
      });
      return field;
    });
  }

  updateInputField(
    id: string,
    changes: InputFieldChanges,
    actorId: string | null,
    reason?: string | null,
  ): Promise<InputField> {
    const validated = InputFieldEntity.validateChanges(changes);

    return this.transaction.run(async ({ repository, audit }) => {
      const field = await repository.updateInputField(id, validated);
      if (!field) {
        throw new EntityNotFoundError(
          'Input field not found',
          'CATALOG_INPUT_FIELD_NOT_FOUND',
          { id },
        );
      }
      await audit.record({
        action: 'catalog.input_field.updated',
        entityType: 'input_field',
        entityId: field.id,
        actorId,
        actorType: actorId ? 'ADMIN' : 'SYSTEM',
        reason: reason ?? null,
        details: { ...validated },
      });
      return field;
    });
  }
}

function notFoundBiller(id: string): EntityNotFoundError {
  return new EntityNotFoundError(
    'Biller not found',
    'CATALOG_BILLER_NOT_FOUND',
    {
      id,
    },
  );
}

function notFoundService(id: string): EntityNotFoundError {
  return new EntityNotFoundError(
    'Service not found',
    'CATALOG_SERVICE_NOT_FOUND',
    { id },
  );
}
