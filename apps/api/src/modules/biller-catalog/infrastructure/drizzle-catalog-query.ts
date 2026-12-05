import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/database-connection.js';
import type {
  BillerDetailsView,
  BillerInputFieldView,
  BillerListItem,
  BillerServiceView,
  CatalogQueryPort,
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
      list.push({
        name: field.name,
        label: field.label,
        type: 'string',
        required: field.isRequired,
        validation: { pattern: field.validationRegex },
      });
      fieldsByService.set(field.serviceId, list);
    }

    const serviceViews: BillerServiceView[] = services.map((service) => ({
      id: service.id,
      name: service.name,
      minAmount: service.minAmount,
      maxAmount: service.maxAmount,
      isActive: service.isActive,
      inputFields: fieldsByService.get(service.id) ?? [],
    }));

    return { ...biller, services: serviceViews };
  }
}
