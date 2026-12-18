import { describe, expect, it } from 'vitest';

import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type {
  BillerIdentityView,
  BillerListItem,
  CatalogQueryPort,
} from '../../biller-catalog/index.js';
import type {
  OutboxPaymentEventReadPort,
  PaymentEventPublicationView,
} from '../../outbox/index.js';
import type {
  PaymentLedgerEntryView,
  PaymentLedgerReadPort,
  PaymentLedgerScope,
} from '../../wallets/index.js';
import { GetPaymentByReferenceService } from './get-payment-by-reference.service.js';
import type {
  PaymentAccessScope,
  PaymentCoreView,
  PaymentQueryPort,
} from './payment-query.port.js';

const NOW = new Date('2026-12-07T10:00:00.000Z');
const CUSTOMER_ID = 'customer-1';
const AGENT_ID = 'agent-1';
const AGENT_WALLET_ID = 'wallet-agent-1';

class FakeQuery implements PaymentQueryPort {
  last: { reference: string; scope: PaymentAccessScope } | undefined;
  result: PaymentCoreView | null = core();

  async findByReference(
    reference: string,
    scope: PaymentAccessScope,
  ): Promise<PaymentCoreView | null> {
    this.last = { reference, scope };
    return this.result;
  }

  async list() {
    return { items: [], page: 1, limit: 20, totalItems: 0, totalPages: 0 };
  }
}

class FakeLedger implements PaymentLedgerReadPort {
  readonly calls: Array<{ paymentId: string; scope: PaymentLedgerScope }> = [];
  entries: readonly PaymentLedgerEntryView[] = [entry()];

  async listPaymentEntries(
    paymentId: string,
    scope: PaymentLedgerScope,
  ): Promise<readonly PaymentLedgerEntryView[]> {
    this.calls.push({ paymentId, scope });
    return this.entries;
  }
}

class FakeOutbox implements OutboxPaymentEventReadPort {
  readonly calls: string[] = [];
  publications: readonly PaymentEventPublicationView[] = [
    {
      id: 'event-1',
      eventType: 'payment.completed',
      status: 'published',
      attempts: 1,
      createdAt: NOW,
      publishedAt: NOW,
      lastPublishError: null,
    },
  ];

  async listForPayment(
    paymentId: string,
  ): Promise<readonly PaymentEventPublicationView[]> {
    this.calls.push(paymentId);
    return this.publications;
  }
}

const biller: BillerIdentityView = {
  id: 'biller-1',
  code: 'ELECTRO',
  name: 'ElectroCo',
  isActive: false,
};

class FakeCatalog implements CatalogQueryPort {
  readonly calls: string[] = [];

  async listActiveBillers(): Promise<BillerListItem[]> {
    return [];
  }

  async findActiveBillerByCode(): Promise<null> {
    return null;
  }

  async findBillerById(id: string): Promise<BillerIdentityView | null> {
    this.calls.push(id);
    return biller;
  }

  async findBillerByCode(): Promise<BillerIdentityView | null> {
    return null;
  }

  async findActivePayableService(): Promise<null> {
    return null;
  }

  async findActivePayableServiceByCode(): Promise<null> {
    return null;
  }
}

interface Harness {
  service: GetPaymentByReferenceService;
  query: FakeQuery;
  ledger: FakeLedger;
  outbox: FakeOutbox;
  catalog: FakeCatalog;
}

function setup(): Harness {
  const query = new FakeQuery();
  const ledger = new FakeLedger();
  const outbox = new FakeOutbox();
  const catalog = new FakeCatalog();

  return {
    service: new GetPaymentByReferenceService(query, ledger, outbox, catalog),
    query,
    ledger,
    outbox,
    catalog,
  };
}

function core(overrides: Partial<PaymentCoreView> = {}): PaymentCoreView {
  return {
    id: 'payment-1',
    reference: 'PL-1',
    customerId: CUSTOMER_ID,
    billerId: 'biller-1',
    agentId: null,
    agentWalletId: null,
    billAccountRef: '01123456789',
    billerReference: null,
    amount: '100.00',
    fee: '2.50',
    commission: '1.00',
    total: '102.50',
    status: 'COMPLETED',
    failureReason: null,
    failureCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    history: [],
    ...overrides,
  };
}

function entry(
  overrides: Partial<PaymentLedgerEntryView> = {},
): PaymentLedgerEntryView {
  return {
    id: 'entry-1',
    reference: 'hold:payment-1',
    walletId: 'wallet-customer-1',
    accountId: CUSTOMER_ID,
    systemKey: null,
    walletType: 'CUSTOMER',
    entryType: 'HOLD',
    bucket: 'HELD',
    amount: '102.50',
    direction: 'credit',
    currency: 'EGP',
    description: null,
    createdAt: NOW,
    ...overrides,
  };
}

const customerScope: PaymentAccessScope = {
  role: 'customer',
  accountId: CUSTOMER_ID,
};

describe('GetPaymentByReferenceService', () => {
  it('looks up a customer payment with the owning account scope', async () => {
    const { service, query, ledger } = setup();

    await service.execute('PL-1', customerScope);

    expect(query.last).toEqual({
      reference: 'PL-1',
      scope: { role: 'customer', accountId: CUSTOMER_ID },
    });
    expect(ledger.calls).toEqual([
      { paymentId: 'payment-1', scope: { kind: 'account', accountId: CUSTOMER_ID } },
    ]);
  });

  it('reads only the agent wallet for an agent-initiated payment', async () => {
    const { service, query, ledger } = setup();
    query.result = core({ agentId: AGENT_ID, agentWalletId: AGENT_WALLET_ID });
    ledger.entries = [entry({ walletId: AGENT_WALLET_ID, walletType: 'AGENT', entryType: 'COMMISSION', amount: '1.00' })];

    await service.execute('PL-1', { role: 'agent', agentId: AGENT_ID });

    expect(ledger.calls).toEqual([
      { paymentId: 'payment-1', scope: { kind: 'wallet', walletId: AGENT_WALLET_ID } },
    ]);
  });

  it('skips the ledger read when an agent payment has no agent wallet', async () => {
    const { service, query, ledger } = setup();
    query.result = core({ agentId: AGENT_ID, agentWalletId: null });
    ledger.entries = [];

    const result = await service.execute('PL-1', {
      role: 'agent',
      agentId: AGENT_ID,
    });

    expect(ledger.calls).toEqual([]);
    expect(result.ledgerEntries).toEqual([]);
    expect(result.currency).toBeNull();
  });

  it('reads every entry for support', async () => {
    const { service, ledger } = setup();

    await service.execute('PL-1', { role: 'support' });

    expect(ledger.calls).toEqual([
      { paymentId: 'payment-1', scope: { kind: 'all' } },
    ]);
  });

  it('trims the reference before looking it up', async () => {
    const { service, query } = setup();

    await service.execute('  PL-1  ', customerScope);

    expect(query.last?.reference).toBe('PL-1');
  });

  it('reports an unknown or out-of-scope payment identically', async () => {
    const { service, query, ledger, outbox } = setup();
    query.result = null;

    const error = await service
      .execute('PL-1', customerScope)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EntityNotFoundError);
    expect(error).toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
    expect(ledger.calls).toEqual([]);
    expect(outbox.calls).toEqual([]);
  });

  it('derives the currency from the ledger and completes the view', async () => {
    const { service, query } = setup();
    query.result = core({ agentId: AGENT_ID, agentWalletId: AGENT_WALLET_ID });

    const result = await service.execute('PL-1', { role: 'support' });

    expect(result).toMatchObject({
      id: 'payment-1',
      currency: 'EGP',
      biller,
      service: null,
      notifications: [],
    });
    expect(result.eventPublications).toHaveLength(1);
    expect(result.ledgerEntries).toHaveLength(1);
  });
});
