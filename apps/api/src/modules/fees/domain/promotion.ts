import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';

export interface PromotionSnapshot {
  readonly id: string;
  readonly billerId: string;
  readonly startDate: Date;
  readonly endDate: Date;
  readonly isActive: boolean;
}

export class Promotion {
  private constructor(private readonly props: PromotionSnapshot) {}

  static create(props: PromotionSnapshot): Promotion {
    if (!props.billerId.trim()) {
      throw new DomainValidationError(
        'Promotion target biller is required.',
        'PROMOTION_BILLER_REQUIRED',
      );
    }
    if (props.endDate <= props.startDate) {
      throw new DomainValidationError(
        'Promotion end date must be after its start date.',
        'PROMOTION_INVALID_INTERVAL',
      );
    }
    return new Promotion({ ...props });
  }

  get snapshot(): PromotionSnapshot {
    return { ...this.props };
  }

  appliesTo(billerId: string, currentTime: Date): boolean {
    return (
      this.props.isActive &&
      this.props.billerId === billerId &&
      this.props.startDate <= currentTime &&
      currentTime < this.props.endDate
    );
  }

  effectiveFee(billerId: string, currentTime: Date, baseFee: Money): Money {
    return this.appliesTo(billerId, currentTime)
      ? new Money('0.00', baseFee.currency)
      : baseFee;
  }
}
