import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  ConflictDomainError,
  DomainValidationError,
} from '../../../common/errors/domain.error.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/database-connection.js';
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
} from '../application/catalog.types.js';
import type { BillerCatalogRepositoryPort } from '../application/ports/biller-catalog.repository.port.js';
import { billers, billerServices, inputFields } from './biller-catalog.schema.js';

type Violation = 'unique' | 'foreign_key' | 'check';

// PostgreSQL error codes (SQLSTATE) for the constraint failures we translate.
const VIOLATIONS: Record<string, Violation> = {
  '23505': 'unique',
  '23503': 'foreign_key',
  '23514': 'check',
};

/** Drizzle wraps the driver's error, so walk the `cause` chain to find the PostgreSQL code. */
function violationOf(error: unknown): Violation | undefined {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 5 && typeof current === 'object' && current !== null;
    depth++
  ) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === 'string' && Object.hasOwn(VIOLATIONS, code)) {
      return VIOLATIONS[code];
    }
    current = cause;
  }
  return undefined;
}

/** Turns a database constraint failure into the matching domain error; anything else is returned unchanged. */
function toDomainError(error: unknown, duplicateMessage: string): unknown {
  switch (violationOf(error)) {
    case 'unique':
      return new ConflictDomainError(
        duplicateMessage,
        'CATALOG_DUPLICATE_VALUE',
      );
    case 'check':
      return new DomainValidationError(
        'The minimum amount must be above zero and must not exceed the maximum amount',
        'CATALOG_INVALID_AMOUNT_RANGE',
        { field: 'minAmount' },
      );
    default:
      return error;
  }
}

@Injectable()
export class DrizzleBillerCatalogRepository
  implements BillerCatalogRepositoryPort
{
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async insertBiller(input: NewBiller): Promise<Biller> {
    try {
      const [row] = await this.db.insert(billers).values(input).returning();
      return row;
    } catch (error) {
      throw toDomainError(error, 'A biller with this code already exists');
    }
  }

  async updateBiller(
    id: string,
    changes: BillerChanges,
  ): Promise<Biller | null> {
    const [row] = await this.db
      .update(billers)
      .set(changes)
      .where(eq(billers.id, id))
      .returning();
    return row ?? null;
  }

  async findServiceById(id: string): Promise<BillerServiceItem | null> {
    const [row] = await this.db
      .select()
      .from(billerServices)
      .where(eq(billerServices.id, id));
    return row ?? null;
  }

  async insertService(
    billerId: string,
    input: NewService,
  ): Promise<BillerServiceWithFields | null> {
    const { inputFields: fields, ...service } = input;
    try {
      // One transaction: either the service and all its fields exist, or none do.
      return await this.db.transaction(async (tx) => {
        const [created] = await tx
          .insert(billerServices)
          .values({ ...service, billerId })
          .returning();
        const createdFields =
          fields.length > 0
            ? await tx
                .insert(inputFields)
                .values(fields.map((field) => ({ ...field, serviceId: created.id })))
                .returning()
            : [];
        return { ...created, inputFields: createdFields };
      });
    } catch (error) {
      // Insert first, then react to the failure: no "check then insert" race.
      if (violationOf(error) === 'foreign_key') return null; // the biller does not exist
      throw toDomainError(
        error,
        'This biller already has a service with this name',
      );
    }
  }

  async updateService(
    id: string,
    changes: ServiceChanges,
  ): Promise<BillerServiceItem | null> {
    try {
      const [row] = await this.db
        .update(billerServices)
        .set(changes)
        .where(eq(billerServices.id, id))
        .returning();
      return row ?? null;
    } catch (error) {
      throw toDomainError(
        error,
        'This biller already has a service with this name',
      );
    }
  }

  async insertInputField(
    serviceId: string,
    input: NewInputField,
  ): Promise<InputField | null> {
    try {
      const [row] = await this.db
        .insert(inputFields)
        .values({ ...input, serviceId })
        .returning();
      return row;
    } catch (error) {
      if (violationOf(error) === 'foreign_key') return null; // the service does not exist
      throw toDomainError(
        error,
        'This service already has an input field with this name',
      );
    }
  }

  async updateInputField(
    id: string,
    changes: InputFieldChanges,
  ): Promise<InputField | null> {
    const [row] = await this.db
      .update(inputFields)
      .set(changes)
      .where(eq(inputFields.id, id))
      .returning();
    return row ?? null;
  }
}
