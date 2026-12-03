import { DomainError } from './domain-error';

export class InvalidMoneyAmountError extends DomainError {
  readonly code = 'INVALID_MONEY_AMOUNT';

  constructor(
    readonly amount: unknown,
    readonly reason: string,
  ) {
    super(`Invalid money amount: ${reason}`);
  }
}

export class InvalidMoneyFactorError extends DomainError {
  readonly code = 'INVALID_MONEY_FACTOR';

  constructor(
    readonly factor: unknown,
    readonly reason: string,
  ) {
    super(`Invalid money factor: ${reason}`);
  }
}

export class InvalidCurrencyError extends DomainError {
  readonly code = 'INVALID_CURRENCY';

  constructor(readonly currency: unknown) {
    super(`Invalid currency: ${String(currency)}`);
  }
}

export class CurrencyMismatchError extends DomainError {
  readonly code = 'CURRENCY_MISMATCH';

  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(`Currency mismatch: expected ${expected}, received ${actual}`);
  }
}

export class InvalidRoundingScaleError extends DomainError {
  readonly code = 'INVALID_ROUNDING_SCALE';

  constructor(readonly scale: unknown) {
    super(`Invalid rounding scale: ${String(scale)}`);
  }
}
