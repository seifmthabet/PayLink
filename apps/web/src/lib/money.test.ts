import { describe, expect, it } from 'vitest'
import {
  addMoney,
  compareMoney,
  formatEgp,
  formatMoney,
  isValidAmount,
  normalize,
  subMoney,
} from './money'

describe('isValidAmount', () => {
  it('accepts positive decimal strings with at most two places', () => {
    expect(isValidAmount('350')).toBe(true)
    expect(isValidAmount('350.5')).toBe(true)
    expect(isValidAmount('350.50')).toBe(true)
    expect(isValidAmount('0.01')).toBe(true)
    expect(isValidAmount(' 12.00 ')).toBe(true)
    expect(isValidAmount('00012.30')).toBe(true)
  })

  it('rejects zero, negatives, exponents and malformed input', () => {
    expect(isValidAmount('')).toBe(false)
    expect(isValidAmount('0')).toBe(false)
    expect(isValidAmount('0.00')).toBe(false)
    expect(isValidAmount('-1.00')).toBe(false)
    expect(isValidAmount('+1.00')).toBe(false)
    expect(isValidAmount('1.234')).toBe(false)
    expect(isValidAmount('1,000.00')).toBe(false)
    expect(isValidAmount('1e3')).toBe(false)
    expect(isValidAmount('.50')).toBe(false)
    expect(isValidAmount('1.')).toBe(false)
    expect(isValidAmount('abc')).toBe(false)
  })
})

describe('normalize', () => {
  it('pads or trims the fraction to two places', () => {
    expect(normalize('350')).toBe('350.00')
    expect(normalize('350.5')).toBe('350.50')
    expect(normalize('00012.30')).toBe('12.30')
  })

  it('keeps a negative sign for internal maths', () => {
    expect(normalize('-0.5')).toBe('-0.50')
  })

  it('throws on malformed input instead of guessing', () => {
    expect(() => normalize('1,000')).toThrow(RangeError)
    expect(() => normalize('')).toThrow(RangeError)
  })
})

describe('formatMoney', () => {
  it('groups thousands and always shows two decimals', () => {
    expect(formatMoney('1234567.8')).toBe('1,234,567.80')
    expect(formatMoney('350')).toBe('350.00')
    expect(formatMoney('0.00')).toBe('0.00')
    expect(formatMoney('-1234.5')).toBe('-1,234.50')
  })

  it('leaves an unparsable API value visible instead of crashing the page', () => {
    expect(formatMoney('not-a-number')).toBe('not-a-number')
  })
})

describe('formatEgp', () => {
  it('formats with EGP prefix', () => {
    expect(formatEgp('350')).toBe('EGP 350.00')
  })
})

describe('compareMoney', () => {
  it('compares by value, not by string length', () => {
    expect(compareMoney('1.10', '1.1')).toBe(0)
    expect(compareMoney('2.00', '10.00')).toBe(-1)
    expect(compareMoney('10.00', '2.00')).toBe(1)
  })

  it('compares negative values', () => {
    expect(compareMoney('-1.00', '0.00')).toBe(-1)
  })
})

describe('addMoney and subMoney', () => {
  it('adds without binary floating point drift', () => {
    expect(addMoney('0.10', '0.20')).toBe('0.30')
    expect(addMoney('350.00', '100.00')).toBe('450.00')
    expect(addMoney('-5.00', '2.50')).toBe('-2.50')
  })

  it('stays exact beyond Number.MAX_SAFE_INTEGER', () => {
    expect(addMoney('9007199254740993.01', '0.01')).toBe(
      '9007199254740993.02',
    )
  })

  it('subtracts and can go negative', () => {
    expect(subMoney('5.00', '5.50')).toBe('-0.50')
    expect(subMoney('350.00', '215.00')).toBe('135.00')
  })

  it('rejects malformed operands', () => {
    expect(() => addMoney('1.00', 'x')).toThrow(RangeError)
    expect(() => subMoney('1.001', '1.00')).toThrow(RangeError)
  })
})
