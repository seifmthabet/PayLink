# PayLink Design Pattern Catalogue

**Prepared:** 18 December 2026  
**Scope:** Five patterns used in the PayLink backend, the problem each addresses, and a review of the implementation.

> **Evidence note:** The repository contains implementation code and test-first history, but does not preserve a before/after AI refactoring transcript for every pattern. The “before” sketches and review prompts below are written for this report; they are not verbatim historical source code or prompts. Replace them with archived snippets/prompts if the course requires proof of the original refactoring sessions.

## Pattern-to-code map

| Pattern | PayLink use | Main implementation |
|---|---|---|
| Adapter | Translate each biller's protocol into PayLink's canonical contract | `apps/api/src/modules/biller-integration/infrastructure/<biller>/` |
| Factory | Select and validate the adapter for a catalog biller code | `apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts` |
| Strategy | Calculate fixed, percentage, and tiered fees behind one interface | `apps/api/src/modules/fees/domain/` |
| State transition table | Allow only valid payment lifecycle transitions | `apps/api/src/modules/payments/domain/payment-transition-table.ts` |
| Observer / publish-subscribe | Deliver payment outcome events asynchronously | `apps/notifications-worker/` and `packages/messaging/` |

## 1. Adapter — biller protocol boundary

**Problem.** ElectroCo uses REST/JSON, AquaCo uses a different XML-style protocol, and other billers have their own request, response, callback, or batch formats. Letting those details leak into payment orchestration would couple money movement to each provider.

**Before (simplified baseline sketch, not a historical snapshot):**

```ts
if (billerCode === 'ELECTROCO') {
  // Build an ElectroCo request and parse its response.
} else if (billerCode === 'AQUACO') {
  // Build an AquaCo request and parse its response.
}
```

**Review prompt written for this report:**

> Review the biller integration boundary. Keep provider protocols and secrets inside the integration module. Define the smallest common contract that inquiry, payment, and status lookup need; map provider-specific outcomes to canonical results; preserve exact money values; and identify risks rather than changing behavior.

**AI answer summary.** Use one `BillerAdapter` port and one implementation per biller. Each adapter owns its wire format and maps provider results to PayLink types. Add a shared contract test suite so all adapters follow the same invariants.

**Human critique.** A common interface can hide real capability differences. The implementation therefore exposes capabilities and typed outcomes, and keeps provider-specific callback and settlement protocols inside the integration boundary. Tests must verify refusal, timeout, malformed response, and exact-money behavior rather than only the happy path.

**Final implementation:**

```ts
export interface BillerAdapter {
  readonly code: string;
  readonly capabilities: BillerCapabilities;
  inquire(request: BillInquiryRequest): Promise<BillInquiryResult>;
  pay(request: BillerPaymentRequest): Promise<BillerPaymentResult>;
  queryStatus(reference: string): Promise<BillerStatusResult>;
}
```

Source: [biller-adapter.port.ts](../apps/api/src/modules/biller-integration/application/ports/biller-adapter.port.ts), [ElectroCo adapter](../apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v1.adapter.ts), [AquaCo adapter](../apps/api/src/modules/biller-integration/infrastructure/aquaco/aquaco.adapter.ts), and [adapter contract tests](../apps/api/test/contracts/biller-adapter.contract.ts).

## 2. Factory — adapter selection

**Problem.** Payment and inquiry workflows need an adapter without knowing how each adapter is constructed or which class serves a biller code.

**Before (simplified baseline sketch, not a historical snapshot):**

```ts
const adapter = billerCode === 'ELECTROCO'
  ? new ElectroCoAdapter()
  : billerCode === 'AQUACO'
    ? new AquaCoAdapter()
    : undefined;
```

**Review prompt written for this report:**

> Review adapter selection for PayLink. Keep selection out of payment and inquiry workflows. Validate registrations at startup, reject duplicate codes, and report a missing registration as a configuration/integration error rather than a customer input error.

**AI answer summary.** Register adapters once, build a code-to-adapter map in a factory, and expose lookup methods to consuming modules.

**Human critique.** A factory should not silently select a default adapter or defer duplicate-registration errors until a payment arrives. The implementation checks codes and duplicates during construction and fails lookup with an explicit gateway error.

**Final implementation:**

```ts
const adapter = this.byCode.get(code);
if (!adapter) {
  throw new ExternalGatewayError(
    `No adapter is registered for biller "${code}"`,
    'BILLER_ADAPTER_NOT_REGISTERED',
    { code },
  );
}
return adapter;
```

Sources: [BillerAdapterFactory](../apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts), [adapter registry](../apps/api/src/modules/biller-integration/infrastructure/biller-adapters.registry.ts), and [factory tests](../apps/api/src/modules/biller-integration/application/biller-adapter.factory.spec.ts).

## 3. Strategy — fee calculation

**Problem.** Billers use different fee rules. A growing conditional in the payment workflow would make fee changes risky and mix policy with payment orchestration.

**Before (simplified baseline sketch, not a historical snapshot):**

```ts
switch (feeType) {
  case 'FIXED': return fixedAmount;
  case 'PERCENTAGE': return amount * percentage;
  case 'TIERED': return calculateTier(amount);
}
```

**Review prompt written for this report:**

> Separate fixed, percentage, and tiered fee algorithms behind one typed interface. Use the existing exact-decimal `Money` value object, validate configuration, and keep rounding behavior explicit.

**AI answer summary.** Define `FeeStrategy.calculate(amount)` and provide one implementation per fee type. Resolve persisted fee policy to a strategy, then calculate without floating-point arithmetic.

**Human critique.** Percentage and tier boundaries need explicit rounding and minimum-fee rules; malformed policy keys must not be silently ignored. The resolver validates configuration, and strategy tests cover boundaries and exact decimal results.

**Final implementation:**

```ts
export interface FeeStrategy {
  calculate(amount: Money): Money;
}
```

The [FeeStrategyResolver](../apps/api/src/modules/fees/domain/fee-strategy-resolver.ts) creates [fixed](../apps/api/src/modules/fees/domain/fixed-fee.strategy.ts), [percentage](../apps/api/src/modules/fees/domain/percentage-fee.strategy.ts), or [tiered](../apps/api/src/modules/fees/domain/tiered-fee.strategy.ts) strategies. See [fee strategy tests](../apps/api/src/modules/fees/domain/fee-strategies.spec.ts).

## 4. State transition table — payment lifecycle

**Problem.** A payment must not jump to an invalid state, and an uncertain payment must not release its hold before the biller outcome is known.

**Before (simplified baseline sketch, not a historical snapshot):**

```ts
payment.status = 'COMPLETED'; // A handler could set a status without validating the prior state.
```

**Review prompt written for this report:**

> Make payment status changes follow the project lifecycle exactly. Keep one auditable transition definition, reject illegal transitions without side effects, and ensure UNKNOWN cannot be refunded directly.

**AI answer summary.** Centralize legal `(status, trigger) -> status` mappings and make the payment aggregate apply only allowed transitions while recording history.

**Human critique.** A table is simpler than one class per state but must be exhaustively tested; callers must not bypass it with direct status mutation. Keep the table as the single source and test every state/trigger pair, including terminal states and `UNKNOWN`.

**Final implementation:**

```ts
UNKNOWN: Object.freeze({
  [PaymentTrigger.BILLER_LATER_CONFIRMED]: 'COMPLETED',
  [PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND]: 'FAILED',
}),
```

There is deliberately no `UNKNOWN -> REFUNDED` transition. Sources: [payment transition table](../apps/api/src/modules/payments/domain/payment-transition-table.ts), [Payment aggregate](../apps/api/src/modules/payments/domain/payment.ts), and [transition-table tests](../apps/api/src/modules/payments/domain/payment-transition-table.spec.ts).

## 5. Observer / publish-subscribe — payment notifications

**Problem.** Notification-provider delays or failures must not hold up a payment or change its financial state. Delivery also needs bounded retries and duplicate-safe processing.

**Before (simplified baseline sketch, not a historical snapshot):**

```ts
await paymentService.complete();
await smsProvider.send(payment); // Synchronous delivery couples payment completion to SMS availability.
```

**Review prompt written for this report:**

> Decouple notification delivery from payment processing. Publish a durable outcome event, consume it in a separate worker, retry retryable failures a bounded number of times, and prove that exhaustion cannot change payment or wallet state.

**AI answer summary.** Publish outcome events through the broker and let a dedicated worker subscribe to the notification queue. Persist attempts, use wait queues for retries, and make terminal notification state idempotent.

**Human critique.** Broker delivery is at-least-once, not exactly-once. A provider could accept a message immediately before the worker crashes; database attempt records and stable metadata reduce duplicate risk but cannot promise provider-side exactly-once delivery. Retry only classified transient failures and keep payment state outside the worker's write boundary.

**Final implementation (consumer excerpt):** the worker validates the retry
stage, delegates delivery, and publishes a retry only when the delivery service
returns one. Payment state remains outside the worker's write boundary.

```ts
// Core flow; surrounding validation and structured error logging are omitted.
private async handleMessage(
  envelope: Envelope<PaymentNotificationPayload>,
  context: ConsumedMessageContext,
): Promise<void> {
  const retryCount = parseNotificationRetryCount(
    context.headers,
    this.config.maxRetries,
  );

  const outcome = await this.deliveryService.deliver(envelope, { retryCount });
  if (outcome.retry) {
    await this.retryPublisher.publish({
      envelope,
      retry: outcome.retry,
      headers: context.headers,
    });
  }
}
```

This is a shortened excerpt of the flow in the actual
[NotificationDeliveryConsumer](../apps/notifications-worker/src/infrastructure/notification-delivery.consumer.ts);
the implementation also logs and rethrows invalid messages or persistence
failures so the shared consumer can apply its acknowledgement/DLQ policy. See
[ADR 0023](./adr/0023-notifications-worker-extraction-and-retries.md).

## Evidence and follow-up

The code excerpts link to the current implementation. The “before” sketches
and five review prompts in this catalogue are explicitly illustrative and
written for this report; they are not archived historical refactor artifacts.
The prompt log contains genuine sessions relevant to notifications and the
Adapter/Factory documentation, but it does not provide original before/after
AI transcripts for all five patterns. Do not treat the illustrative prompts
or answer summaries as historical records. See the project
[prompt log](./prompt-log.md).
