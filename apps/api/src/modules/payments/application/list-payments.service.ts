import type {
  PaymentAccessScope,
  PaymentListPage,
  PaymentListQuery,
  PaymentQueryPort,
} from './payment-query.port.js';

export class ListPaymentsService {
  constructor(private readonly query: PaymentQueryPort) {}

  execute(
    query: PaymentListQuery,
    scope: PaymentAccessScope,
  ): Promise<PaymentListPage> {
    return this.query.list(query, scope);
  }
}
