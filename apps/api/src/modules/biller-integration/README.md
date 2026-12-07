# Biller Integration

One adapter class per biller. Each adapter hides its biller's protocol (REST,
XML, async callbacks, batch files) behind the `BillerAdapter` port, and the
`BillerAdapterFactory` finds the right adapter by biller code.

```text
payment flow ──> BILLER_ADAPTER_FACTORY.forCode('ELECTROCO') ──> BillerAdapter
                                                                    │
                          inquire() · pay() · queryStatus()         ▼
                          canonical results only            ElectroCo adapter ──> mock / real biller
```

## What an adapter returns

Every adapter speaks the same vocabulary (`application/biller-adapter.types.ts`).

| Call          | Results                                                                            |
| ------------- | ---------------------------------------------------------------------------------- |
| `inquire`     | `FOUND` (with `amountDue` as `Money`), `NOT_FOUND`, `NOT_SUPPORTED`, `UNAVAILABLE` |
| `pay`         | `PAID`, `ACCEPTED_PENDING`, `REFUSED` (with a canonical `reasonCode`), `TIMEOUT`   |
| `queryStatus` | any `pay` result, or `NOT_FOUND`                                                   |

The rules in short: never throw for something a biller can do, never leak the
biller's own types, keep money exact, send the payment reference so repeating a
payment is safe, and treat a read timeout or a 5xx as `TIMEOUT` (unknown), not
as a failure. The full list is on the `BillerAdapter` interface.

## Adding a biller (hard case 8)

1. Write one class that implements `BillerAdapter` under
   `infrastructure/<biller>/`. Keep everything specific to the biller inside it.
2. Add the class to `BILLER_ADAPTER_CLASSES` in
   `infrastructure/biller-adapters.registry.ts`. That is the one registration line.
3. Write the adapter's spec and call the shared contract suite:

```ts
import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from '../../../../../test/contracts/biller-adapter.contract.js';

describeBillerAdapterContract('ElectroCo v1', async () => {
  // Start or reset the mock biller, build the adapter with a short timeout.
  return {
    adapter,
    knownAccountInputs: { meterNumber: '12345678' },
    unknownAccountInputs: { meterNumber: '00000000' },
    acceptedAmount: new Money('200.00', 'EGP'),
    arrange: async (scenario) => {
      /* ACCEPT, REFUSE, NO_ANSWER, UNREACHABLE */
    },
    dispose: async () => {
      /* stop servers */
    },
  };
});
```

No other module changes. `test/contracts/fake-biller.adapter.ts` is a complete
example in one small class.
