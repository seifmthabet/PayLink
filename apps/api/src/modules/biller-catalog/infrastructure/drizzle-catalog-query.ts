import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  BillerDetailsView,
  BillerIdentityView,
  BillerInputFieldView,
  BillerListItem,
  BillerServiceView,
  CatalogQueryPort,
  PayableServiceView,
} from '../application/ports/catalog-query.port.js';
import {
  billers,
  billerServices,
  inputFields,
} from './biller-catalog.schema.js';

/**
 * Drizzle adapter for the public catalog read side. It returns read models, not
 * ORM rows, so internal columns never leak into the HTTP contract.
 */
@Injectable()
export class DrizzleCatalogQuery implements CatalogQueryPort {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async listActiveBillers(): Promise<BillerListItem[]> {
    return this.db
      .select({
        id: billers.id,
        code: billers.code,
        name: billers.name,
        description: billers.description,
        isActive: billers.isActive,
      })
      .from(billers)
      .where(eq(billers.isActive, true))
      .orderBy(asc(billers.name));
  }

  async findActiveBillerByCode(
    code: string,
  ): Promise<BillerDetailsView | null> {
    const [biller] = await this.db
      .select({
        id: billers.id,
        code: billers.code,
        name: billers.name,
        description: billers.description,
        isActive: billers.isActive,
      })
      .from(billers)
      .where(and(eq(billers.code, code), eq(billers.isActive, true)));

    if (!biller) {
      return null;
    }

    const services = await this.db
      .select()
      .from(billerServices)
      .where(
        and(
          eq(billerServices.billerId, biller.id),
          eq(billerServices.isActive, true),
        ),
      )
      .orderBy(asc(billerServices.name));

    if (services.length === 0) {
      return { ...biller, services: [] };
    }

    const fields = await this.db
      .select()
      .from(inputFields)
      .where(
        and(
          inArray(
            inputFields.serviceId,
            services.map((service) => service.id),
          ),
          eq(inputFields.isActive, true),
        ),
      )
      .orderBy(asc(inputFields.name));

    const fieldsByService = new Map<string, BillerInputFieldView[]>();
    for (const field of fields) {
      const list = fieldsByService.get(field.serviceId) ?? [];
      list.push(toInputFieldView(field));
      fieldsByService.set(field.serviceId, list);
    }

    const serviceViews: BillerServiceView[] = services.map((service) => ({
      id: service.id,
      code: service.code,
      name: service.name,
      amountMode: service.amountMode === 'open' ? 'open' : 'fixed',
      minAmount: service.minAmount,
      maxAmount: service.maxAmount,
      isActive: service.isActive,
      inputFields: fieldsByService.get(service.id) ?? [],
    }));

    return { ...biller, services: serviceViews };
  }

  async findBillerById(id: string): Promise<BillerIdentityView | null> {
    // No `is_active` filter on purpose: this backs historical payment reads,
    // and a disabled biller must still be labelled on past payments.
    const [biller] = await this.db
      .select({
        id: billers.id,
        code: billers.code,
        name: billers.name,
        isActive: billers.isActive,
      })
      .from(billers)
      .where(eq(billers.id, id))
      .limit(1);

    return biller ?? null;
  }

  async findBillerByCode(code: string): Promise<BillerIdentityView | null> {
    // Includes disabled billers so historical settlement reconciliation still works.
    const [biller] = await this.db
      .select({
        id: billers.id,
        code: billers.code,
        name: billers.name,
        isActive: billers.isActive,
      })
      .from(billers)
      .where(eq(billers.code, code))
      .limit(1);

    return biller ?? null;
  }

  async findActivePayableService(
    serviceId: string,
  ): Promise<PayableServiceView | null> {
    // The service and its biller must both be active: disabling a biller stops
    // new payments for all of its services without touching their own flags.
    const [row] = await this.db
      .select(PAYABLE_SERVICE_COLUMNS)
      .from(billerServices)
      .innerJoin(billers, eq(billerServices.billerId, billers.id))
      .where(
        and(
          eq(billerServices.id, serviceId),
          eq(billerServices.isActive, true),
          eq(billers.isActive, true),
        ),
      );

    return row
      ? this.withActiveFields({
          ...row,
          amountMode: row.amountMode === 'open' ? 'open' : 'fixed',
        })
      : null;
  }

  async findActivePayableServiceByCode(
    billerCode: string,
    serviceCode: string,
  ): Promise<PayableServiceView | null> {
    const [row] = await this.db
      .select(PAYABLE_SERVICE_COLUMNS)
      .from(billerServices)
      .innerJoin(billers, eq(billerServices.billerId, billers.id))
      .where(
        and(
          eq(billers.code, billerCode),
          eq(billerServices.code, serviceCode),
          eq(billerServices.isActive, true),
          eq(billers.isActive, true),
        ),
      );

    return row
      ? this.withActiveFields({
          ...row,
          amountMode: row.amountMode === 'open' ? 'open' : 'fixed',
        })
      : null;
  }

  private async withActiveFields(
    row: PayableServiceRow,
  ): Promise<PayableServiceView> {
    const fields = await this.db
      .select()
      .from(inputFields)
      .where(
        and(
          eq(inputFields.serviceId, row.serviceId),
          eq(inputFields.isActive, true),
        ),
      )
      .orderBy(asc(inputFields.name));

    return { ...row, inputFields: fields.map(toInputFieldView) };
  }
}

const PAYABLE_SERVICE_COLUMNS = {
  serviceId: billerServices.id,
  serviceCode: billerServices.code,
  serviceName: billerServices.name,
  category: billerServices.category,
  amountMode: billerServices.amountMode,
  minAmount: billerServices.minAmount,
  maxAmount: billerServices.maxAmount,
  billerId: billers.id,
  billerCode: billers.code,
  billerName: billers.name,
} as const;

type PayableServiceRow = Omit<
  PayableServiceView,
  'inputFields'
>;

function toInputFieldView(
  field: typeof inputFields.$inferSelect,
): BillerInputFieldView {
  return {
    name: field.name,
    label: field.label,
    type: field.type === 'number' ? 'number' : 'string',
    required: field.isRequired,
    validation: {
      pattern: field.validationRegex,
      ...(field.minLength === null ? {} : { minLength: field.minLength }),
      ...(field.maxLength === null ? {} : { maxLength: field.maxLength }),
    },
  };
}
