import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount } from '../src/billers/electroco-v1/amount.js';

describe('parseAmount', () => {
  it.each([
    ['200.00', 20000n],
    ['200', 20000n],
    ['5.5', 550n],
    ['0.01', 1n],
    ['199.99', 19999n],
    ['200.01', 20001n],
    ['999999999.99', 99999999999n],
  ])('reads %s as %s piasters', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it.each([
    '0',
    '0.00',
    '-5',
    '1.234',
    '1,5',
    '.5',
    '5.',
    '',
    ' 5',
    '1e3',
    '1000000000',
    200,
    null,
    undefined,
  ])('rejects %j', (raw) => {
    expect(parseAmount(raw)).toBeUndefined();
  });
});

describe('formatAmount', () => {
  it.each([
    [20000n, '200.00'],
    [1n, '0.01'],
    [550n, '5.50'],
    [35075n, '350.75'],
  ])('writes %s piasters as %s', (piasters, expected) => {
    expect(formatAmount(piasters)).toBe(expected);
  });

  it('round-trips without losing a piaster', () => {
    for (const raw of ['0.01', '0.10', '199.99', '200.00', '200.01']) {
      expect(formatAmount(parseAmount(raw)!)).toBe(raw);
    }
  });
});
