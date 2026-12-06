import { assertWalletId } from '../domain/index.js';
import { HoldAmount, type HoldFundsInput } from '../domain/index.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type { CaptureHoldInput, ReleaseHoldInput } from './wallet-hold.port.js';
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

  captureHold(input: CaptureHoldInput) {
    assertOperationIdentity(input.paymentId, input.actorId);
    if (!input.billerId.trim()) {
      throw new DomainValidationError('A biller id is required.', 'HOLD_BILLER_ID_REQUIRED');
    }
    return this.holds.captureHold(input);
  }

  releaseHold(input: ReleaseHoldInput) {
    assertOperationIdentity(input.paymentId, input.actorId);
    return this.holds.releaseHold(input);
  }

  getWalletBalances(walletId: string) {
    assertWalletId(walletId);
    return this.holds.getWalletBalances(walletId);
  }
}

function assertOperationIdentity(paymentId: string, actorId: string): void {
  if (!paymentId.trim() || !actorId.trim()) {
    throw new DomainValidationError('A payment id and actor id are required.', 'HOLD_INPUT_REQUIRED');
  }
}
