import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type { OutboxPaymentEventReadPort } from '../../outbox/index.js';
import type {
  PaymentLedgerReadPort,
  PaymentLedgerScope,
} from '../../wallets/index.js';
import type {
  PaymentAccessScope,
  PaymentCoreView,
  PaymentDetailView,
  PaymentQueryPort,
} from './payment-query.port.js';

/**
 * Reads one payment by reference and completes it with the records owned by
 * the other modules: wallet ledger entries, outbox publication state and the
 * biller label.
 *
 * The payment itself is scoped in the query. The ledger read is scoped too, so
 * a customer only sees entries on their own wallet and an agent only sees
 * entries on the payment's agent wallet. Support sees every entry linked to
 * the payment. Notification delivery records do not exist yet, so the
 * `notifications` list is always empty — outbox publication must never be
 * presented as a delivered notification.
 */
export class GetPaymentByReferenceService {
  constructor(
    private readonly query: PaymentQueryPort,
    private readonly ledger: PaymentLedgerReadPort,
    private readonly outbox: OutboxPaymentEventReadPort,
    private readonly catalog: CatalogQueryPort,
  ) {}

  async execute(
    referenceInput: string,
    scope: PaymentAccessScope,
  ): Promise<PaymentDetailView> {
    const reference = referenceInput.trim();
    const payment = await this.query.findByReference(reference, scope);

    if (!payment) {
      // Deliberately identical for an unknown reference and an out-of-scope
      // payment: the caller cannot learn whether a reference exists.
      throw new EntityNotFoundError('Payment not found.', 'PAYMENT_NOT_FOUND');
    }

    const ledgerScope = ledgerScopeFor(payment, scope);
    const [ledgerEntries, eventPublications, biller] = await Promise.all([
      ledgerScope === null
        ? Promise.resolve([] as const)
        : this.ledger.listPaymentEntries(payment.id, ledgerScope),
      this.outbox.listForPayment(payment.id),
      this.catalog.findBillerById(payment.billerId),
    ]);

    return {
      ...payment,
      currency: ledgerEntries[0]?.currency ?? null,
      biller,
      service: null,
      ledgerEntries,
      eventPublications,
      notifications: [],
    };
  }
}

/**
 * The wallet-side slice of a payment that the caller may read. An agent
 * payment without an agent wallet has no agent-owned entries, so it skips the
 * ledger query instead of reading rows it would only drop.
 */
function ledgerScopeFor(
  payment: PaymentCoreView,
  scope: PaymentAccessScope,
): PaymentLedgerScope | null {
  if (scope.role === 'support') {
    return { kind: 'all' };
  }

  if (scope.role === 'customer') {
    return { kind: 'account', accountId: scope.accountId };
  }

  return payment.agentWalletId === null
    ? null
    : { kind: 'wallet', walletId: payment.agentWalletId };
}
