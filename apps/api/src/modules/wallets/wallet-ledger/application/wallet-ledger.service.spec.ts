import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import { vi } from 'vitest';
import type { WalletLedgerPort } from './wallet-ledger.port.js';
import { WalletLedgerService } from './wallet-ledger.service.js';

describe('WalletLedgerService', () => {
  const ledgerMock = {
    createWalletForAccount: vi.fn(),
    createLedgerTransaction: vi.fn(),
    getWalletBalance: vi.fn(),
    topUpWithAgentCash: vi.fn(),
    topUpWithCard: vi.fn(),
  };
  const ledger: WalletLedgerPort = ledgerMock as unknown as WalletLedgerPort;
  let service: WalletLedgerService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new WalletLedgerService(ledger);
  });

  it('passes exact, fixed-scale decimal strings to the ledger adapter', async () => {
    ledgerMock.createLedgerTransaction.mockResolvedValue({
      id: 'transaction-1',
      reference: 'reference-1',
      description: null,
      createdAt: new Date(0),
      entries: [],
    });

    await service.createLedgerTransaction({
      reference: 'reference-1',
      entries: [
        { walletId: 'wallet-1', amount: '0.10' },
        { walletId: 'wallet-2', amount: '-0.10' },
      ],
    });

    expect(ledgerMock.createLedgerTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [
          { walletId: 'wallet-1', amount: '0.10' },
          { walletId: 'wallet-2', amount: '-0.10' },
        ],
      }),
    );
  });

  it('rejects fractions of a minor unit instead of letting NUMERIC round them', async () => {
    expect(() =>
      service.createLedgerTransaction({
        reference: 'reference-1',
        entries: [{ walletId: 'wallet-1', amount: '0.001' }],
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'INVALID_LEDGER_ENTRY_PRECISION',
      }),
    );
    expect(ledgerMock.createLedgerTransaction).not.toHaveBeenCalled();
  });

  it('rejects empty entry sets before opening a database transaction', async () => {
    expect(() =>
      service.createLedgerTransaction({
        reference: 'reference-1',
        entries: [],
      }),
    ).toThrow(DomainValidationError);
    expect(ledgerMock.createLedgerTransaction).not.toHaveBeenCalled();
  });

  it('rejects unbalanced entries before opening a database transaction', () => {
    expect(() =>
      service.createLedgerTransaction({
        reference: 'reference-1',
        entries: [{ walletId: 'wallet-1', amount: '1.00' }],
      }),
    ).toThrow(
      expect.objectContaining({ code: 'LEDGER_TRANSACTION_NOT_BALANCED' }),
    );
    expect(ledgerMock.createLedgerTransaction).not.toHaveBeenCalled();
  });

  it('passes the normalized reference and entries to the ledger adapter', async () => {
    ledgerMock.createLedgerTransaction.mockResolvedValue({
      id: 'transaction-1',
      reference: 'reference-1',
      description: null,
      createdAt: new Date(0),
      entries: [],
    });

    await service.createLedgerTransaction({
      reference: '  reference-1  ',
      entries: [
        { walletId: ' wallet-1 ', amount: '0.1' },
        { walletId: 'wallet-2', amount: '-0.10' },
      ],
    });

    expect(ledgerMock.createLedgerTransaction).toHaveBeenCalledWith({
      reference: 'reference-1',
      entries: [
        { walletId: 'wallet-1', amount: '0.10' },
        { walletId: 'wallet-2', amount: '-0.10' },
      ],
    });
  });

  it('validates account and wallet ids before calling the adapter', () => {
    expect(() => service.createWalletForAccount('   ')).toThrow(
      expect.objectContaining({ code: 'WALLET_ACCOUNT_ID_REQUIRED' }),
    );
    expect(() => service.getWalletBalance('  ')).toThrow(
      expect.objectContaining({ code: 'WALLET_ID_REQUIRED' }),
    );

    expect(ledgerMock.createWalletForAccount).not.toHaveBeenCalled();
    expect(ledgerMock.getWalletBalance).not.toHaveBeenCalled();
  });

  it('rejects self-transfers on the same wallet and bucket before opening a database transaction', () => {
    expect(() =>
      service.createLedgerTransaction({
        reference: 'self-transfer-1',
        entries: [
          { walletId: 'wallet-1', amount: '-1000.00' },
          { walletId: 'wallet-1', amount: '1000.00' },
        ],
      }),
    ).toThrow(
      expect.objectContaining({ code: 'LEDGER_SELF_TRANSFER_NOT_ALLOWED' }),
    );
    expect(ledgerMock.createLedgerTransaction).not.toHaveBeenCalled();
  });

  it('normalizes a simulated card top-up and forwards it to the ledger port', async () => {
    ledgerMock.topUpWithCard.mockResolvedValue({
      id: 'topup-card-1',
      reference: 'topup:card:customer-1:card-1',
      amount: '250.00',
      method: 'card',
      currency: 'EGP',
      status: 'completed',
      createdAt: new Date(0),
    });

    await service.topUpWithCard({
      accountId: ' customer-1 ',
      amount: '250',
      actorId: ' customer-1 ',
      idempotencyKey: ' card-1 ',
      cardToken: ' tok_sim_visa ',
    });

    expect(ledgerMock.topUpWithCard).toHaveBeenCalledWith({
      accountId: 'customer-1',
      amount: '250.00',
      actorId: 'customer-1',
      idempotencyKey: 'card-1',
      cardToken: 'tok_sim_visa',
    });
  });

  it('rejects negative or missing-key card top-ups', () => {
    expect(() =>
      service.topUpWithCard({
        accountId: 'customer-1',
        amount: '-10.00',
        actorId: 'customer-1',
        idempotencyKey: 'card-1',
      }),
    ).toThrow(
      expect.objectContaining({ code: 'TOPUP_AMOUNT_MUST_BE_POSITIVE' }),
    );

    expect(() =>
      service.topUpWithCard({
        accountId: 'customer-1',
        amount: '10.00',
        actorId: 'customer-1',
        idempotencyKey: '   ',
      }),
    ).toThrow(
      expect.objectContaining({ code: 'TOPUP_IDEMPOTENCY_KEY_REQUIRED' }),
    );
  });

  it('normalizes an agent-cash top-up amount', async () => {
    ledgerMock.topUpWithAgentCash.mockResolvedValue({
      id: 'topup-1',
      reference: 'topup:test',
      amount: '500.00',
      currency: 'EGP',
      status: 'completed',
      createdAt: new Date(0),
    });

    await service.topUpWithAgentCash({
      accountId: 'customer-1',
      amount: '500',
      actorId: 'agent-1',
      idempotencyKey: 'cash-1',
    });

    expect(ledgerMock.topUpWithAgentCash).toHaveBeenCalledWith({
      accountId: 'customer-1',
      amount: '500.00',
      actorId: 'agent-1',
      idempotencyKey: 'cash-1',
    });
  });

  it('rejects negative and missing actor top-ups', () => {
    expect(() =>
      service.topUpWithAgentCash({
        accountId: 'customer-1',
        amount: '-1.00',
        actorId: 'agent-1',
        idempotencyKey: 'cash-1',
      }),
    ).toThrow(DomainValidationError);

    expect(() =>
      service.topUpWithAgentCash({
        accountId: 'customer-1',
        amount: '1.00',
        actorId: '',
        idempotencyKey: 'cash-1',
      }),
    ).toThrow(
      expect.objectContaining({ code: 'TOPUP_ACTOR_REQUIRED' }),
    );
  });
});
