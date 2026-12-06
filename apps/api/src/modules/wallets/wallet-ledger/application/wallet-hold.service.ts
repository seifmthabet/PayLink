import { assertWalletId } from '../domain/index.js';
import { HoldAmount, type HoldFundsInput } from '../domain/index.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type { WalletHoldPort } from './wallet-hold.port.js';

export class WalletHoldService {
  constructor(private readonly holds: WalletHoldPort) {}

  holdFunds(input: HoldFundsInput) {
    assertWalletId(input.walletId);
    if (!input.paymentId.trim() || !input.actorId.trim()) {
      throw new DomainValidationError('A payment id and actor id are required.', 'HOLD_INPUT_REQUIRED');
    }
    return this.holds.holdFunds({ ...input, amount: HoldAmount.parse(input.amount).value });
  }

  getWalletBalances(walletId: string) {
    assertWalletId(walletId);
    return this.holds.getWalletBalances(walletId);
  }
}
