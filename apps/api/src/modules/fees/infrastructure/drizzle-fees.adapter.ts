import { and, eq, gt, lte } from 'drizzle-orm';
import type { DatabaseExecutor } from '../../../database/index.js';
import type {
  FeePolicyConfiguration,
} from '../domain/fee-strategy-resolver.js';
import type { PromotionSnapshot } from '../domain/promotion.js';
import type {
  FeePolicyCategory,
  FeePolicyPort,
  FeePolicyView,
  FeePromotionPort,
} from '../application/fees.port.js';
import { feePolicies, feePromotions } from './fees.schema.js';

export class DrizzleFeesAdapter
  implements FeePolicyPort, FeePromotionPort
{
  constructor(private readonly db: DatabaseExecutor) {}

  async findApplicable(
    billerId: string,
    category: FeePolicyCategory,
  ): Promise<FeePolicyView | null> {
    const [billerPolicy] = await this.db
      .select()
      .from(feePolicies)
      .where(and(eq(feePolicies.billerId, billerId), eq(feePolicies.isActive, true)))
      .limit(1);
    const [categoryPolicy] = billerPolicy
      ? [billerPolicy]
      : await this.db
          .select()
          .from(feePolicies)
          .where(and(eq(feePolicies.category, category), eq(feePolicies.isActive, true)))
          .limit(1);
    return categoryPolicy ? toPolicyView(categoryPolicy) : null;
  }

  async list(): Promise<FeePolicyView[]> {
    const rows = await this.db.select().from(feePolicies);
    return rows.map(toPolicyView);
  }

  async update(
    id: string,
    policy: FeePolicyConfiguration,
  ): Promise<FeePolicyView | null> {
    const [row] = await this.db
      .update(feePolicies)
      .set({
        strategyType: policy.type,
        config: policy.config,
      })
      .where(eq(feePolicies.id, id))
      .returning();
    return row ? toPolicyView(row) : null;
  }

  async createPromotion(
    promotion: Omit<PromotionSnapshot, 'id'>,
  ): Promise<PromotionSnapshot> {
    const [row] = await this.db
      .insert(feePromotions)
      .values({
        billerId: promotion.billerId,
        startDate: promotion.startDate,
        endDate: promotion.endDate,
        isActive: promotion.isActive,
      })
      .returning();
    return {
      id: row.id,
      billerId: row.billerId,
      startDate: row.startDate,
      endDate: row.endDate,
      isActive: row.isActive,
    };
  }

  async findActivePromotion(
    billerId: string,
    currentTime: Date,
  ): Promise<PromotionSnapshot | null> {
    const [row] = await this.db
      .select()
      .from(feePromotions)
      .where(
        and(
          eq(feePromotions.billerId, billerId),
          eq(feePromotions.isActive, true),
          lte(feePromotions.startDate, currentTime),
          gt(feePromotions.endDate, currentTime),
        ),
      )
      .limit(1);
    return row
      ? {
          id: row.id,
          billerId: row.billerId,
          startDate: row.startDate,
          endDate: row.endDate,
          isActive: row.isActive,
        }
      : null;
  }
}

function toPolicyView(row: typeof feePolicies.$inferSelect): FeePolicyView {
  return {
    id: row.id,
    billerId: row.billerId,
    category: row.category as FeePolicyCategory | null,
    type: row.strategyType as FeePolicyView['type'],
    config: row.config as FeePolicyView['config'],
    isActive: row.isActive,
  };
}
