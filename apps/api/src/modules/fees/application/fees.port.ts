import type {
  FeePolicyConfiguration,
  FeeStrategyType,
} from '../domain/fee-strategy-resolver.js';
import type { PromotionSnapshot } from '../domain/promotion.js';

export const FEE_POLICY_PORT = Symbol('FEE_POLICY_PORT');
export const FEE_PROMOTION_PORT = Symbol('FEE_PROMOTION_PORT');

export type FeePolicyCategory =
  | 'ELECTRICITY'
  | 'WATER'
  | 'MOBILE'
  | 'INTERNET';

export interface FeePolicyView {
  readonly id: string;
  readonly billerId: string | null;
  readonly category: FeePolicyCategory | null;
  readonly type: FeeStrategyType;
  readonly config: FeePolicyConfiguration['config'];
  readonly isActive: boolean;
}

export interface FeePolicyPort {
  findApplicable(
    billerId: string,
    category: FeePolicyCategory,
  ): Promise<FeePolicyView | null>;
  list(): Promise<FeePolicyView[]>;
  update(
    id: string,
    policy: FeePolicyConfiguration,
  ): Promise<FeePolicyView | null>;
  createPromotion(
    promotion: Omit<PromotionSnapshot, 'id'>,
  ): Promise<PromotionSnapshot>;
}

export interface FeePromotionPort {
  findActivePromotion(
    billerId: string,
    currentTime: Date,
  ): Promise<PromotionSnapshot | null>;
}

export const FEES_TRANSACTION_PORT = Symbol('FEES_TRANSACTION_PORT');

export interface FeeMutationRepository {
  list(): Promise<FeePolicyView[]>;
  update(
    id: string,
    policy: FeePolicyConfiguration,
  ): Promise<FeePolicyView | null>;
  createPromotion(
    promotion: Omit<PromotionSnapshot, 'id'>,
  ): Promise<PromotionSnapshot>;
}

export interface FeesTransactionContext {
  repository: FeeMutationRepository;
  audit: import('../../audit/index.js').AuditPort;
}

export interface FeesTransactionPort {
  run<T>(work: (tx: FeesTransactionContext) => Promise<T>): Promise<T>;
}
