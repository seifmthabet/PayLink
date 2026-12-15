import {
  LedgerTransaction,
  MAX_LEDGER_REFERENCE_LENGTH,
} from './ledger-transaction.js';

function expectCode(operation: () => unknown, code: string): void {
  expect(operation).toThrow(expect.objectContaining({ code }));
}

describe('LedgerTransaction', () => {
  it('normalizes reference, description, wallet ids and amounts', () => {
    const transaction = LedgerTransaction.create({
      reference: '  reference-1  ',
      description: '  transfer  ',
      entries: [
        { walletId: ' wallet-1 ', amount: '0.1' },
        { walletId: 'wallet-2', amount: '-0.10' },
      ],
    });

    expect(transaction.toInput()).toEqual({
      reference: 'reference-1',
      description: 'transfer',
      entries: [
        { walletId: 'wallet-1', amount: '0.10' },
        { walletId: 'wallet-2', amount: '-0.10' },
      ],
    });
  });

  it('omits an empty description', () => {
    const transaction = LedgerTransaction.create({
      reference: 'reference-1',
      description: '   ',
      entries: [
        { walletId: 'wallet-1', amount: '1.00' },
        { walletId: 'wallet-2', amount: '-1.00' },
      ],
    });

    expect(transaction.toInput().description).toBeUndefined();
  });

  it('requires a reference', () => {
    expectCode(
      () =>
        LedgerTransaction.create({
          reference: '   ',
          entries: [{ walletId: 'wallet-1', amount: '1.00' }],
        }),
      'LEDGER_TRANSACTION_REFERENCE_REQUIRED',
    );
  });

  it('rejects references beyond the column length', () => {
    expectCode(
      () =>
        LedgerTransaction.create({
          reference: 'x'.repeat(MAX_LEDGER_REFERENCE_LENGTH + 1),
          entries: [{ walletId: 'wallet-1', amount: '1.00' }],
        }),
      'LEDGER_TRANSACTION_REFERENCE_TOO_LONG',
    );
  });

  it('requires at least one entry', () => {
    expectCode(
      () => LedgerTransaction.create({ reference: 'reference-1', entries: [] }),
      'LEDGER_TRANSACTION_ENTRIES_REQUIRED',
    );
  });

  it('requires every entry to reference a wallet', () => {
    expectCode(
      () =>
        LedgerTransaction.create({
          reference: 'reference-1',
          entries: [
            { walletId: ' ', amount: '1.00' },
            { walletId: 'wallet-2', amount: '-1.00' },
          ],
        }),
      'LEDGER_ENTRY_WALLET_ID_REQUIRED',
    );
  });

  it('rejects entries that do not sum to zero before persisting', () => {
    expectCode(
      () =>
        LedgerTransaction.create({
          reference: 'reference-1',
          entries: [{ walletId: 'wallet-1', amount: '1.00' }],
        }),
      'LEDGER_TRANSACTION_NOT_BALANCED',
    );
  });

  it('accepts a balanced transaction with more than two entries', () => {
    const transaction = LedgerTransaction.create({
      reference: 'reference-1',
      entries: [
        { walletId: 'wallet-1', amount: '2.00' },
        { walletId: 'wallet-2', amount: '-1.50' },
        { walletId: 'wallet-3', amount: '-0.50' },
      ],
    });

    expect(transaction.entries).toHaveLength(3);
  });

  it('rejects self-transfers targeting the same wallet and bucket', () => {
    expectCode(
      () =>
        LedgerTransaction.create({
          reference: 'self-transfer-1',
          entries: [
            { walletId: 'wallet-1', amount: '-1000.00' },
            { walletId: 'wallet-1', amount: '1000.00' },
          ],
        }),
      'LEDGER_SELF_TRANSFER_NOT_ALLOWED',
    );

    expectCode(
      () =>
        LedgerTransaction.create({
          reference: 'self-transfer-2',
          entries: [
            { walletId: 'wallet-1', bucket: 'AVAILABLE', amount: '-10.00' },
            { walletId: ' wallet-1 ', amount: '10.00' },
          ],
        }),
      'LEDGER_SELF_TRANSFER_NOT_ALLOWED',
    );
  });

  it('allows same-wallet transfers across different buckets such as AVAILABLE and HELD', () => {
    const transaction = LedgerTransaction.create({
      reference: 'hold-1',
      entries: [
        { walletId: 'wallet-1', bucket: 'AVAILABLE', amount: '-100.00' },
        { walletId: 'wallet-1', bucket: 'HELD', amount: '100.00' },
      ],
    });

    expect(transaction.entries).toHaveLength(2);
  });
});
