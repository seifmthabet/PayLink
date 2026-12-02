# ADR 0001 — Money precision and rounding

- **Status:** Accepted
- **Date:** 2026-12-02
- **Package:** `@repo/shared-kernel`

## Context

PayLink holds other people's money and must satisfy N-09: all money uses exact
decimal types, never floating point. Fees are calculated with exact decimal
arithmetic (US-23), and the domain model already defines `Money` as an amount
plus a currency.

JavaScript `number` is binary floating point, so values such as `0.1 + 0.2`
and `1.005` cannot be represented exactly. The shared kernel needs one
authoritative money primitive that every service can depend on.

## Decision

### 1. `decimal.js` is the decimal engine

`Money` wraps a private `decimal.js` value. The package uses its own
`Decimal.clone` configuration and never mutates the global decimal.js
configuration.

- Precision: 40 significant digits.
- Exponent display bounds: `toExpNeg = -9`, `toExpPos = 21`.
- Public API exposes strings only. There is no `toNumber()`, no `number`
  constructor overload, and no float conversion.

### 2. Rounding is `ROUND_HALF_UP`

`Money.round(scale = 2)` uses decimal.js `ROUND_HALF_UP`, which rounds a tie
**away from zero**:

| Input | Scale | Result |
|---|---:|---|
| `2.344` | 2 | `2.34` |
| `2.345` | 2 | `2.35` |
| `2.355` | 2 | `2.36` |
| `-2.344` | 2 | `-2.34` |
| `-2.345` | 2 | `-2.35` |
| `1.005` | 2 | `1.01` |
| `0.004` | 2 | `0.00` |
| `0.005` | 2 | `0.01` |
| `2.5` | 0 | `3` |
| `-2.5` | 0 | `-3` |

The default scale is 2 because EGP has two minor units. The maximum accepted
scale is 40, matching the internal precision. Rounding is explicit:
`add`, `subtract`, and `multiply` preserve the exact decimal value, so callers
can compose calculations before quantizing once.

`toFixed(scale)` is display formatting only. It does not change the stored
value.

### 3. Currency is part of the value object

`Money` stores a three-letter uppercase currency code. Addition, subtraction,
and ordering require matching currencies and throw `CurrencyMismatchError`
otherwise. Equality across currencies returns `false`. Currency codes are
normalized from input (`egp` → `EGP`).

### 4. Money inputs are strings

The constructor and `multiply` accept decimal strings only. This prevents
binary floating-point values from entering the domain at the boundary.
Invalid input raises a domain error instead of silently coercing.

### 5. `Clock` is an injectable port

The kernel defines `Clock { now(): Date }` and a default `SystemClock`.
Consumers depend on the port so tests can inject a deterministic clock. Each
`SystemClock.now()` call returns a fresh `Date`.

### 6. Domain errors carry stable codes

`DomainError` is the base class. Money-specific errors are:

- `InvalidMoneyAmountError` — `INVALID_MONEY_AMOUNT`
- `InvalidMoneyFactorError` — `INVALID_MONEY_FACTOR`
- `InvalidCurrencyError` — `INVALID_CURRENCY`
- `CurrencyMismatchError` — `CURRENCY_MISMATCH`
- `InvalidRoundingScaleError` — `INVALID_ROUNDING_SCALE`

## Consequences

- Money arithmetic is exact and deterministic across services.
- Values may carry more than two decimal places until an explicit `round()`.
  Callers must round at the boundary where a quantized amount is required.
- API and database adapters must serialize money as strings, never numbers.
- Fee rules can multiply exact values and round once at the end.
- The rounding mode is fixed for the kernel. A future need for a different
  mode would require a new ADR and an explicit API, not a global setting.

## Alternatives considered

- **JavaScript `number` / floating point:** rejected by N-09 and unsafe for
  money.
- **`big.js`:** viable, but decimal.js provides the precision and rounding
  modes needed here and is already the chosen dependency.
- **`ROUND_HALF_EVEN` (banker's rounding):** statistically appealing, but the
  requirements and tests specify half-up behavior.
- **Global decimal.js configuration:** rejected because it would affect
  unrelated code in the process.
