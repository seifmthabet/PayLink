import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import { vi } from 'vitest';
import type { WalletLedgerPort } from './wallet-ledger.port.js';
import { WalletLedgerService } from './wallet-ledger.service.js';

describe('WalletLedgerService', () => {
  const ledgerMock = {
    createWalletForUser: vi.fn(),
    createLedgerTransaction: vi.fn(),
    getWalletBalance: vi.fn(),
  };
  const ledger: WalletLedgerPort = ledgerMock;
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
});
