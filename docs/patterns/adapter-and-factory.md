# Adapter and Factory

## Problem

Each biller exposes a different protocol and vocabulary: for example, ElectroCo is REST/JSON, AquaCo is SOAP-style XML, TopUpNet is async with callbacks, and NetCo uses daily batch files. If payment orchestration or other feature modules called vendor clients directly, vendor-specific request/response shapes, timeout mapping, and routing decisions would leak across the codebase.

The Adapter pattern gives each biller one implementation of the canonical `BillerAdapter` port (same operations and canonical results). The Factory resolves the registered adapter by the catalog biller code. Registration is owned by `biller-integration`, so callers depend on the port/factory token, not concrete adapters.

## Code before

The repository history does not contain an earlier hard-coded switch-based biller router to quote. The example below is **illustrative** (not historical PayLink code) to show the problem this design avoids:

```ts
function adapterFor(code: string) {
  switch (code) {
    case 'ELECTROCO':
      return electroCoClient; // vendor-specific client
    case 'AQUACO':
      return aquaCoClient;
    case 'TOPUPNET':
      return topUpNetClient;
    default:
      throw new Error(`Unsupported biller: ${code}`);
  }
}
```

As billers are added, callers must change and learn each vendor integration. The return types are also not normalized, which makes failures and "unknown/timeout" semantics easy to mishandle.

## AI refactoring prompt

The original implementation predates this note. This is a representative prompt for the refactoring exercise (not claimed as the historical prompt that introduced the code):

> Refactor biller routing so payment orchestration does not know vendor protocols or concrete adapter classes. Define a canonical `BillerAdapter` port; implement one adapter per biller that translates protocol details to canonical results; resolve adapters by exact catalog biller code via a factory. Validate malformed/duplicate registrations at startup, return a stable gateway error for unregistered codes, wire providers through Nest composition, and keep concrete adapters private to `biller-integration`. Add tests for lookup, missing/duplicate registrations, and adapter contract behavior.

## AI answer

Concise reconstruction (not a verbatim transcript). The linked source files are authoritative.

The implementation separates responsibilities:

1. **`BillerAdapter` port** (`application/ports/biller-adapter.port.ts`) defines canonical `inquire`, `pay`, `queryStatus`, `capabilities`, and timeout behavior. Adapters hide protocol details and return canonical outcomes (`FOUND/NOT_FOUND/UNAVAILABLE`, `PAID/ACCEPTED_PENDING/REFUSED/TIMEOUT/NOT_FOUND`).
2. **`BillerAdapterFactory`** (`application/biller-adapter.factory.ts`) builds a registry map by adapter code, rejects malformed/duplicate codes at construction time, resolves exact case-sensitive code matches, and throws a gateway error (`BILLER_ADAPTER_NOT_REGISTERED`) for missing registrations.
3. **Provider composition** (`infrastructure/biller-adapter.providers.ts` + `infrastructure/biller-adapters.registry.ts`) registers adapter classes, injects the concrete instances, and exposes only `BILLER_ADAPTER_FACTORY` from the module. `BillerIntegrationModule` also owns provider-specific callback/settlement/batch wiring (e.g. TopUpNet callback protocol, NetCo batch worker/store) without leaking provider details outside the module.

Factory lookup (actual shape):

```ts
forCode(code: string): BillerAdapter {
  const adapter = this.byCode.get(code);

  if (!adapter) {
    throw new ExternalGatewayError(
      `No adapter is registered for biller "${code}"`,
      'BILLER_ADAPTER_NOT_REGISTERED',
      { code },
    );
  }

  return adapter;
}
```

## Critique

### Correct

- Vendor wire formats/parsing stay inside adapters; callers use canonical types and outcomes.
- Factory lookup removes a growing routing switch from application code.
- Startup validation makes malformed/duplicate registrations fail fast.
- Exact code matching and an explicit "not registered" gateway error avoid silent misrouting.
- Shared contract tests (`test/contracts/biller-adapter.contract.ts`) enforce consistent adapter behavior.

### Wrong or overstated

- "Adding a biller is always one adapter class + one registry line" is too broad. It is true for stateless adapters, but stateful/provider-specific integrations may also require module wiring/config/secrets/callback or worker resources (e.g. NetCo batch store/worker, TopUpNet callback protocol).
- Unknown biller code is not a customer validation issue; it is an integration/setup problem and must not fall back to another adapter.

### Unnecessary

- A second switch or a parallel "supported codes" list would duplicate the factory registry.
- A shared base adapter class is unnecessary because protocols and failure mappings differ by biller.
- Exporting concrete adapters/controllers internals from `biller-integration` would weaken the module boundary (ADR 0017).

### Risky

- Normalizing/case-folding codes can hide catalog-registration mismatches; current factory uses exact, case-sensitive matching.
- Returning a default adapter for unknown codes can route payments to the wrong biller.
- Mapping timeouts/ambiguous responses to definitive refusal can release funds when the biller may have accepted payment; adapters must preserve canonical timeout/unknown semantics.

## Final code

The final design is already implemented in `biller-integration`; this note documents it (no application behavior change intended by this issue).

Key implementation points:
- Canonical port: `BillerAdapter` + canonical result types.
- Factory: `BillerAdapterFactory` (exact lookup, startup validation, stable gateway error).
- Composition: `billerAdapterProviders(...)` + `BILLER_ADAPTER_CLASSES` registry.
- Boundary: `BillerIntegrationModule` exports `BILLER_ADAPTER_FACTORY` (and related ports/registries), while provider adapters/protocols remain internal.

For concrete adapter list and "add a biller" steps, see the module guide: [`apps/api/src/modules/biller-integration/README.md`](../../apps/api/src/modules/biller-integration/README.md).

## References (authoritative code/tests)

- [`apps/api/src/modules/biller-integration/application/ports/biller-adapter.port.ts`](../../apps/api/src/modules/biller-integration/application/ports/biller-adapter.port.ts)
- [`apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts`](../../apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts)
- [`apps/api/src/modules/biller-integration/application/biller-adapter.factory.spec.ts`](../../apps/api/src/modules/biller-integration/application/biller-adapter.factory.spec.ts)
- [`apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.ts`](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.ts)
- [`apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.spec.ts`](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.spec.ts)
- [`apps/api/src/modules/biller-integration/infrastructure/biller-adapters.registry.ts`](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapters.registry.ts)
- [`apps/api/src/modules/biller-integration/biller-integration.module.ts`](../../apps/api/src/modules/biller-integration/biller-integration.module.ts)
- [`apps/api/test/contracts/biller-adapter.contract.ts`](../../apps/api/test/contracts/biller-adapter.contract.ts)
