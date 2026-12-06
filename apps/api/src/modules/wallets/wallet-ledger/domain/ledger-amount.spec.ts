import { LedgerAmount } from './ledger-amount.js';

function expectCode(operation: () => unknown, code: string): void {
  expect(operation).toThrow(expect.objectContaining({ code }));
}

describe('LedgerAmount', () => {
  it('normalizes valid amounts to the fixed persisted scale', () => {
    expect(LedgerAmount.parse('10.5').toFixed()).toBe('10.50');
    expect(LedgerAmount.parse('+1').toFixed()).toBe('1.00');
    expect(LedgerAmount.parse('-0.10').toFixed()).toBe('-0.10');
  });

  it('accepts the full NUMERIC(19,2) integer range', () => {
    expect(LedgerAmount.parse('99999999999999999.99').toFixed()).toBe(
      '99999999999999999.99',
    );
  });

  it('rejects strings that are not decimal numbers', () => {
    expectCode(() => LedgerAmount.parse('ten'), 'INVALID_LEDGER_ENTRY_AMOUNT');
    expectCode(() => LedgerAmount.parse(''), 'INVALID_LEDGER_ENTRY_AMOUNT');
  });

  it('rejects fractions of a minor unit instead of rounding them', () => {
    expectCode(
      () => LedgerAmount.parse('0.001'),
      'INVALID_LEDGER_ENTRY_PRECISION',
    );
  });

  it('rejects amounts outside NUMERIC(19,2)', () => {
    expectCode(
      () => LedgerAmount.parse('100000000000000000.00'),
      'LEDGER_ENTRY_AMOUNT_OUT_OF_RANGE',
    );
  });

  it('rejects zero amounts', () => {
    expectCode(
      () => LedgerAmount.parse('0'),
      'LEDGER_ENTRY_AMOUNT_MUST_BE_NONZERO',
    );
  });

  it('sums exactly and reports a zero total', () => {
    const total = LedgerAmount.parse('0.10').add(LedgerAmount.parse('-0.10'));

    expect(total.isZero()).toBe(true);
    expect(total.toFixed()).toBe('0.00');
  });
});
