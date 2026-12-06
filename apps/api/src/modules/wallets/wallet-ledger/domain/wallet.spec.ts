import { assertAccountId, assertWalletId } from './wallet.js';

function expectCode(operation: () => unknown, code: string): void {
  expect(operation).toThrow(expect.objectContaining({ code }));
}

describe('wallet invariants', () => {
  it('requires a non-empty account id', () => {
    expectCode(
      () => assertAccountId('   '),
      'WALLET_ACCOUNT_ID_REQUIRED',
    );
    expect(() => assertAccountId('account-1')).not.toThrow();
  });

  it('requires a wallet id when calculating a balance', () => {
    expectCode(() => assertWalletId(''), 'WALLET_ID_REQUIRED');
    expect(() => assertWalletId('wallet-1')).not.toThrow();
  });
});
