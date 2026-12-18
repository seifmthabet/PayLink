# ElectroCo API v2 Change Report

**Change commit:** `5d0fd74` (`Feat/electroco v2 adapter (#156)`)  
**Requirement:** absorb ElectroCo's field-name, amount-unit, and signing changes inside the ElectroCo integration and configuration.

## Change summary

The v2 adapter preserves the canonical `BillerAdapter` contract used by inquiry, payment, and status lookup. Protocol selection is configuration-driven. The ElectroCo boundary converts between PayLink's exact EGP `Money` values and v2 piasters, signs v2 requests with configured key material, and maps v2 error envelopes to canonical results. The payment and wallet modules do not need to know about those wire details.

## Exact files changed

The v2 commit changes these seven files:

1. `.env.example` — v2 version/key configuration examples.
2. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v1.adapter.ts` — delegates according to the selected ElectroCo protocol.
3. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.ts` — v2 request signing, field mapping, piaster conversion, and response mapping.
4. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.adapter-helpers.ts` — helpers shared within the ElectroCo integration.
5. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.ts` — protocol selection and required v2 configuration validation.
6. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.spec.ts` — v2 protocol and boundary tests.
7. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.spec.ts` — configuration validation tests.

All changed application source and test files are under the ElectroCo integration directory. The only other file is the root environment template. No payment orchestration, wallet, fee, account, or reconciliation module file is changed by this commit.

## Verification

The v2 adapter tests cover request signing for inquiry/payment/status, piaster conversion at the adapter boundary, canonical error mapping, and rejecting invalid money before sending a request. Configuration tests cover protocol selection and required key material. The full API unit/coverage run on 18 December 2026 passed 100 test files and 878 tests, including the adapter unit specs.

This verifies the adapter contract and mock-level behavior; it is not a claim that the system was tested against a live ElectroCo v2 production endpoint.

## Evidence

- [ElectroCo v2 adapter](../apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.ts)
- [ElectroCo protocol configuration](../apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.ts)
- [ElectroCo v2 tests](../apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.spec.ts)
- [ElectroCo v2 configuration tests](../apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.spec.ts)
- [Biller integration boundary ADR](./adr/0017-biller-integration-owns-provider-protocols.md)
