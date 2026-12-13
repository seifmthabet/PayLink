# Adapter and Factory

## Problem

Each biller exposes a different protocol and vocabulary: for example, AquaCo
uses SOAP-style XML, while other integrations use JSON or asynchronous and
batch workflows. Letting payment orchestration call vendor clients directly
would spread protocol checks, vendor response types and routing decisions
through the application.

The Adapter pattern gives each biller one implementation of the canonical
`BillerAdapter` port. The Factory selects the registered adapter for a catalog
biller code. The module owns registration, so callers depend on the port and
factory rather than concrete adapters.

## Code before

The repository history contains no earlier biller integration module or
hard-coded routing switch to quote. This illustrative example shows the
problem a switch-based design would create; it is not historical PayLink code:

```ts
function adapterFor(code: string) {
  switch (code) {
    case "ELECTROCO":
      return electroCoClient;
    case "AQUACO":
      return aquaCoClient;
    default:
      throw new Error(`Unsupported biller: ${code}`);
  }
}
```

As billers are added, callers must know each integration and update the
switch. The example also leaves the shape of the returned clients and the
meaning of an unknown code undefined.

## AI refactoring prompt

The original implementation predates this note. This representative prompt is
for documenting the refactoring exercise; it is not claimed to be the
historical prompt that introduced the code.

> Refactor biller routing so payment orchestration does not know vendor
> protocols or concrete adapter classes. Define a canonical `BillerAdapter`
> port; let one adapter per biller translate its protocol and responses into
> canonical results; resolve adapters by exact catalog biller code through a
> factory. Validate malformed and duplicate registrations at startup, return a
> stable gateway error for an unregistered code, and wire implementations via
> Nest providers. Keep concrete adapters private to Biller Integration and add
> tests for lookup, missing and duplicate registrations, and registering a new
> adapter.

## AI answer

This is a concise reconstruction of the answer, not a verbatim transcript. The
linked source files are the authoritative implementation.

The implementation separates three responsibilities:

1. `BillerAdapter` defines the canonical `inquire`, `pay` and `queryStatus`
   operations and their result types. Implementations hide HTTP, XML, callback
   and batch-specific details and return canonical outcomes.
2. `BillerAdapterFactory` builds a map by adapter code. It rejects malformed
   and duplicate codes during construction, resolves exact code matches, and
   reports a missing registration as `BILLER_ADAPTER_NOT_REGISTERED`.
3. `billerAdapterProviders` registers adapter classes, collects their
   instances, and constructs the factory. The biller registry is the
   composition point; `BillerIntegrationModule` exports only the factory.

The factory lookup is intentionally small:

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

The production implementation and its tests are linked below:

- [BillerAdapter port](../../apps/api/src/modules/biller-integration/application/ports/biller-adapter.port.ts)
- [BillerAdapterFactory](../../apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts)
- [Provider composition](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.ts)
- [Adapter registry](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapters.registry.ts)
- [Factory tests](../../apps/api/src/modules/biller-integration/application/biller-adapter.factory.spec.ts)
- [Provider tests](../../apps/api/src/modules/biller-integration/infrastructure/biller-adapter.providers.spec.ts)

## Critique

### Correct

- Keeping vendor types and protocol parsing inside the adapter preserves the
  application boundary.
- A factory built from registered implementations avoids a growing switch in
  payment orchestration.
- Startup validation makes duplicate or malformed registrations visible before
  a payment depends on them.
- Contract tests give every adapter the same behavioral expectations.

### Wrong or overstated

- “Adding a biller always needs only one adapter and one registry line” is too
  broad. It holds for a stateless adapter, but NetCo also needs durable batch
  storage and a worker.
- An unknown biller code is not a customer validation error; it indicates a
  missing integration registration and must not silently fall back to another
  adapter.

### Unnecessary

- A second switch or a separate list of supported codes would duplicate the
  factory's registry.
- A shared base class is not useful merely because adapters share an interface;
  their wire protocols and failure mappings differ.
- Exporting concrete adapters from Biller Integration would couple consumers to
  infrastructure that belongs inside the module.

### Risky

- Normalizing an adapter code to lowercase or silently trimming it can conceal
  a catalog/registration mismatch. The current factory uses exact,
  case-sensitive matching.
- Returning a default adapter for an unknown code can send a payment to the
  wrong biller.
- Treating timeouts or ambiguous server responses as definitive refusals can
  release a payment hold when the biller may have accepted the payment. Each
  adapter must preserve the canonical outcome semantics.

## Final code

The final design is already implemented in Biller Integration; this issue adds
the pattern note and does not change application behavior. The factory uses
the `BillerAdapter` port as its boundary, provider registration composes the
instances, and the module exports only `BILLER_ADAPTER_FACTORY`. A new
stateless adapter is added to the registry; adapters with durable resources
also wire those resources in the module.

See the [Biller Integration guide](../../apps/api/src/modules/biller-integration/README.md)
for the concrete adapter list and steps for adding one.
