import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type {
  FeePolicyConfiguration,
} from '../domain/fee-strategy-resolver.js';
import { Promotion, type PromotionSnapshot } from '../domain/promotion.js';
import type { FeesTransactionPort, FeePolicyView } from './fees.port.js';

export class FeesAdminService {
  constructor(
    private readonly transactions: FeesTransactionPort,
    private readonly catalog: CatalogQueryPort,
  ) {}

  async listPolicies(
  ): Promise<FeePolicyView[]> {
    return this.transactions.run(({ repository }) => repository.list());
  }

  updatePolicy(
    id: string,
    policy: FeePolicyConfiguration,
    actorId: string,
    reason?: string,
  ): Promise<FeePolicyView> {
    return this.transactions.run(async ({ repository, audit }) => {
      const updated = await repository.update(id, policy);
      if (!updated) {
        throw new EntityNotFoundError(
          'Fee rule not found.',
          'FEE_POLICY_NOT_FOUND',
        );
      }
      await audit.record({
        action: 'fees.policy.updated',
        entityType: 'fee_policy',
        entityId: id,
        actorId,
        actorType: 'ADMIN',
        reason: reason ?? null,
        details: { type: policy.type, config: policy.config },
      });
      return updated;
    });
  }

  createPromotion(
    billerCode: string,
    startsAt: Date,
    endsAt: Date,
    isActive: boolean,
    actorId: string,
  ): Promise<PromotionSnapshot> {
    return this.transactions.run(async ({ repository, audit }) => {
      const biller = await this.catalog.findActiveBillerByCode(billerCode);
      if (!biller) {
        throw new EntityNotFoundError(
          'Biller not found.',
          'FEE_PROMOTION_BILLER_NOT_FOUND',
        );
      }
      const promotion = Promotion.create({
        id: '',
        billerId: biller.id,
        startDate: startsAt,
        endDate: endsAt,
        isActive,
      });
      const created = await repository.createPromotion({
        billerId: promotion.snapshot.billerId,
        startDate: promotion.snapshot.startDate,
        endDate: promotion.snapshot.endDate,
        isActive: promotion.snapshot.isActive,
      });
      await audit.record({
        action: 'fees.promotion.created',
        entityType: 'fee_promotion',
        entityId: created.id,
        actorId,
        actorType: 'ADMIN',
        reason: null,
        details: {
          billerCode,
          startDate: startsAt.toISOString(),
          endDate: endsAt.toISOString(),
          isActive,
        },
      });
      return created;
    });
  }
}
