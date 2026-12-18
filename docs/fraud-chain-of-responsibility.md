# Chain of Responsibility in the Fraud Module

## 1. Context

The PayLink Fraud Module is responsible for evaluating whether a payment
attempt is allowed before the payment proceeds through the rest of the
application.

A payment may be rejected for several independent reasons, for example:

-   The account is blocked.
-   The payment amount is below the configured minimum.
-   The payment amount exceeds the configured maximum.
-   The payment would cause the account to exceed its daily limit.
-   Required account or payment information is invalid or unavailable.

These checks are separate business rules. They may evolve independently,
and some of them may require data from other modules, such as account
status, Settings, Payments, or Wallet Ledger.

If all checks are placed inside one large method, the Fraud application
service can become difficult to maintain. Adding a new rule may require
changing an existing method, and the order and responsibility of each
check can become unclear.

The **Chain of Responsibility (CoR)** pattern provides a way to organize
these checks as a sequence of independent handlers. Each handler
performs one check and either allows evaluation to continue or stops the
chain with a rejection result.

The chain represents the fraud-evaluation flow; it does not replace the
responsibilities of the other modules. For example, the Wallet Ledger
remains responsible for its hold and ledger invariants, while the Fraud
Module decides whether the payment attempt satisfies the configured
fraud rules.

## 2. Suggested Solution

Apply Chain of Responsibility to the Fraud Module by representing each
fraud rule as a handler that implements a common contract.

A conceptual contract could look like this:

``` typescript
interface FraudCheckHandler {
  setNext(handler: FraudCheckHandler): FraudCheckHandler;
  handle(context: FraudEvaluationContext): Promise<FraudEvaluationResult>;
}
```

The exact method names and return types should follow the existing
project conventions. The important idea is that every handler receives
the same evaluation context and has a consistent way to continue or stop
the evaluation.

### Suggested handlers

  -----------------------------------------------------------------------------
  Handler                       Responsibility          When it rejects
  ----------------------------- ----------------------- -----------------------
  AccountBlockedHandler         Checks whether the      The account is blocked.
                                account is currently    
                                blocked.                

  PaymentMinimumAmountHandler   Checks the configured   The payment amount is
                                minimum payment amount. below the minimum.

  PaymentMaximumAmountHandler   Checks the configured   The payment amount is
                                maximum payment amount. above the maximum.

  DailyLimitHandler             Calculates the          The payment would
                                account's daily usage   exceed the daily limit.
                                and checks the          
                                applicable account      
                                limit.                  

  AdditionalFraudRulesHandler   Hosts another           Its specific rule is
                                independent fraud rule  violated.
                                only when such a rule   
                                is actually required by 
                                the product.            
  -----------------------------------------------------------------------------

The table is illustrative. Do not create an empty or generic handler
just to reach a particular number of handlers. Each handler should
represent a real business rule.

### Evaluation context

Pass the information needed by the checks through a dedicated context
object, rather than repeatedly passing unrelated parameters.

For example:

``` typescript
interface FraudEvaluationContext {
  accountId: string;
  accountType: 'BASIC' | 'VERIFIED';
  paymentAmount: Money;
  paymentId: string;
  // Add only data required by the actual fraud rules.
}
```

Use the project's shared `Money` type for monetary values. Do not
convert monetary values to JavaScript `number` for calculations.

The daily-limit handler should use the existing, approved data-access
contracts to calculate usage. That calculation must account for
completed payments and active holds according to the agreed lifecycle
rules, without counting a captured hold twice.

### Flow

A typical evaluation could follow this order:

1.  The Fraud application service creates the evaluation context.
2.  The first handler checks whether the account is blocked.
3.  If the account is allowed, the next handler validates the minimum
    amount.
4.  The next handler validates the maximum amount.
5.  The daily-limit handler checks whether the payment would exceed the
    account's configured daily limit.
6.  If all required handlers pass, the chain returns an allowed result.
7.  If a handler rejects the payment, evaluation stops and returns a
    clear rejection reason.

The order should be intentional. Cheap checks that do not require
database access are generally good candidates to run before more
expensive checks, provided that doing so does not violate business or
security requirements.

## 3. Why Chain of Responsibility? --- Tradeoffs

### Why it fits

**Separation of responsibilities**

Each handler owns one fraud rule. The daily-limit logic does not need to
know how account blocking is implemented, and the amount-validation
logic does not need to know how daily usage is calculated.

**Extensibility**

A new fraud rule can usually be introduced as another handler and added
to the chain, without turning one central method into a long sequence of
conditionals.

**Readable evaluation flow**

The configured order of handlers makes the evaluation sequence explicit.
Developers can understand which checks run and where a rejection can
occur.

**Independent testing**

Each handler can be tested against its own rule, while the chain can be
tested separately to verify ordering, continuation, and early rejection.

**Consistent rejection behavior**

Handlers can return a common result structure, allowing the application
layer to handle fraud decisions consistently.

### Tradeoffs and limitations

**Order matters**

A handler may depend on a previous check or may be more expensive than
another. An incorrect order can waste resources or produce confusing
behavior. The chain order must therefore be documented and tested.

**More classes and wiring**

A small set of simple checks may not justify many separate classes. CoR
introduces additional abstractions and wiring, so it should be used
where the rules are sufficiently independent or likely to evolve.

**Control flow can be less obvious**

The execution path is distributed across handlers. Debugging may require
tracing the chain rather than reading one method from top to bottom.

**Shared context can grow**

If every new rule adds more fields to the context, it can become a large
object containing unrelated data. Keep it focused and introduce
additional data only when a real handler needs it.

**It does not solve concurrency by itself**

This is an important limitation for daily limits. Two payment requests
can both pass a read-only daily-limit check using the same previous
usage value. The Chain of Responsibility pattern does not make that
check atomic.

The actual payment reservation and daily-limit enforcement must use an
appropriate database transaction and concurrency-control mechanism.
Reuse the existing wallet-hold and locking approach where it provides
the required guarantees. The chain organizes the checks; it is not a
substitute for transactional consistency.

**It does not replace module boundaries**

Handlers should depend on application ports or public contracts, not
directly on another module's internal repositories, database schemas, or
infrastructure classes. The pattern must respect PayLink's
modular-monolith and hexagonal-architecture rules.

## 4. How You Apply It

A practical implementation can be organized in the Fraud Module's
existing architecture. Adapt names and locations to the repository's
current structure rather than creating a parallel structure.

### Domain layer

Keep business concepts and rules that do not require frameworks or
infrastructure here.

Possible responsibilities:

-   Fraud decision/result types.
-   Rejection reasons.
-   Pure amount-range rules, if they belong to the domain.
-   Interfaces or abstractions only when they are genuinely domain
    concepts.

Do not put NestJS decorators, Drizzle queries, HTTP response objects, or
database access in the domain layer.

### Application layer

The application layer coordinates the evaluation.

Possible responsibilities:

-   `EvaluatePaymentFraud` use case.
-   `FraudEvaluationContext`.
-   The handler contract, if it is an application-level orchestration
    abstraction.
-   Chain construction or orchestration.
-   Application ports for retrieving settings, account status, and daily
    usage.

The use case should start the chain and return its result. It should not
contain every fraud rule itself.

### Infrastructure layer

Infrastructure provides adapters for external data and technical
concerns.

Examples:

-   Adapter for retrieving fraud settings through the Settings Module's
    supported public contract.
-   Adapter for obtaining account blocking status through an approved
    public contract.
-   Adapter for retrieving the required payment/hold usage data through
    approved module contracts.

Do not query another module's tables directly or import its internal
implementation. Follow the project's public `index.js` boundaries and
existing ports.

### Module wiring

Use the Fraud Module's existing NestJS wiring to construct the handlers
and connect them in the intended order.

A conceptual example:

``` typescript
const chain = accountBlockedHandler
  .setNext(paymentMinimumAmountHandler)
  .setNext(paymentMaximumAmountHandler)
  .setNext(dailyLimitHandler);

const result = await chain.handle(context);
```

This is illustrative pseudocode. The actual implementation should use
the repository's established dependency-injection and
provider-registration conventions. Avoid manually constructing
dependencies if the module already uses NestJS providers for this
purpose.

### Example handler behavior

A handler should do one job and make its decision explicit:

``` typescript
class PaymentMinimumAmountHandler implements FraudCheckHandler {
  constructor(
    private readonly settings: FraudSettingsPort,
    private next?: FraudCheckHandler,
  ) {}

  setNext(handler: FraudCheckHandler): FraudCheckHandler {
    this.next = handler;
    return handler;
  }

  async handle(
    context: FraudEvaluationContext,
  ): Promise<FraudEvaluationResult> {
    const minimum = await this.settings.getMinimumPaymentAmount();

    if (context.paymentAmount.lessThan(minimum)) {
      return {
        allowed: false,
        reason: 'PAYMENT_BELOW_MINIMUM',
      };
    }

    if (this.next) {
      return this.next.handle(context);
    }

    return { allowed: true };
  }
}
```

The method names on `Money` and the shape of `FraudEvaluationResult`
above are examples. Use the actual shared-kernel API and result
conventions in PayLink. Do not copy this snippet blindly if it conflicts
with existing types.

### Important implementation details

1.  **Settings:** Read the configured minimum, maximum, and daily limits
    through the existing Settings Module contract. Avoid hardcoding
    business limits inside handlers.
2.  **Money:** Use the shared `Money` abstraction for all monetary
    comparisons and calculations.
3.  **Daily usage:** Ensure completed payments and active holds are
    included correctly, and captured holds are not double-counted.
4.  **Concurrency:** Make the final limit check/reservation safe under
    concurrent requests using the project's transaction and locking
    strategy. A prior read-only handler result must not be treated as a
    concurrency guarantee.
5.  **Blocking:** Check the account's current blocking state.
    Block/unblock operations and their audit events must follow the
    existing Account/Fraud and Audit integration contracts.
6.  **Audit:** Do not make every fraud rejection an account-block audit
    event. Audit account blocking and unblocking as distinct
    state-changing actions, using the existing Audit Module.
7.  **Errors and results:** Return framework-independent fraud decisions
    from application/domain code. Let the API layer map them to HTTP
    responses.
8.  **Idempotency:** Preserve the existing payment idempotency behavior.
    Repeated attempts must not create duplicate reservations or
    misleading audit events.
9.  **Testing:** Test each handler independently, then test the complete
    chain for order, early rejection, and allowed outcomes. Add
    PostgreSQL integration/concurrency tests for the actual daily-limit
    reservation mechanism.

## 5. Alternative Solutions

Chain of Responsibility is not the only way to organize fraud checks.
Consider these alternatives:

### A. One service with sequential validation

A single `FraudEvaluationService` runs all checks in order.

``` typescript
async evaluate(context: FraudEvaluationContext) {
  await this.checkAccountBlocked(context);
  await this.checkPaymentAmount(context);
  await this.checkDailyLimit(context);
}
```

**Advantages** - Simple and easy to follow. - Less class and
dependency-injection wiring. - Suitable when the rules are few and
unlikely to change.

**Disadvantages** - The service can become large as rules grow. -
Responsibilities are grouped into one class. - Adding rules may
repeatedly modify the same service.

**When to choose it:** When the Fraud Module has only a few stable
checks and introducing a chain would add more complexity than value.

### B. Strategy Pattern

Each strategy represents a different way to perform a fraud evaluation
or apply a policy. A resolver selects the appropriate strategy.

**Advantages** - Useful when the system must choose one algorithm from
several alternatives. - Keeps alternative algorithms isolated.

**Disadvantages** - A fraud evaluation often needs to run several
checks, not choose only one. - A resolver that selects one strategy does
not naturally express sequential checks with early rejection.

**When to choose it:** When behavior varies by a category or mode and
one strategy is selected for a given evaluation, rather than when all
independent checks must run.

### C. Specification Pattern

Each fraud rule is represented as a specification that can determine
whether a payment satisfies a condition. Specifications can sometimes be
combined using AND, OR, and NOT.

**Advantages** - Good for expressing and composing business
predicates. - Useful when rules need to be reused in different
combinations. - Can make complex rule expressions easier to describe.

**Disadvantages** - Requires a clear approach to asynchronous checks and
data retrieval. - Combining specifications does not automatically define
execution order or short-circuit behavior. - It does not solve database
concurrency.

**When to choose it:** When fraud rules need to be composed into
configurable logical expressions, rather than simply executed in a fixed
sequence.

### D. Rules Engine

A rules engine evaluates a collection of rules, potentially driven by
configuration or business users.

**Advantages** - Can support highly dynamic rules. - Rules may be
changed without changing application code, depending on the engine. -
Useful when the number and complexity of rules become substantial.

**Disadvantages** - More infrastructure and operational complexity. -
Harder to debug and test if rule execution is not transparent. - May be
excessive for a small, well-defined set of PayLink fraud rules.

**When to choose it:** When fraud policies become numerous, dynamic, and
managed by non-developers, and the project can justify the additional
complexity.

### Comparison

  -----------------------------------------------------------------------
  Approach                Best suited for         Main drawback
  ----------------------- ----------------------- -----------------------
  Chain of Responsibility Sequential independent  Order and wiring must
                          checks with early       be managed
                          rejection               

  Sequential service      Small, stable set of    Service may grow too
                          checks                  large

  Strategy                Selecting one algorithm Does not naturally run
                          or policy               all checks

  Specification           Composing reusable      Execution order and
                          business conditions     async work need care

  Rules Engine            Large, dynamic rule     Higher complexity and
                          sets                    operational cost
  -----------------------------------------------------------------------

## Conclusion

Chain of Responsibility is a reasonable fit for the Fraud Module when
fraud evaluation consists of multiple independent checks that should run
in a defined sequence and stop as soon as one check rejects the payment.

It improves separation of responsibilities, extensibility, and
testability. However, it should remain focused on organizing the
evaluation flow. Settings retrieval, account state, payment/hold data,
audit recording, and transactional daily-limit enforcement must continue
to use the existing PayLink module contracts and architecture.

The most important distinction is:

**Chain of Responsibility decides how fraud checks are organized and
executed; database transactions and locking guarantee that concurrent
payment attempts cannot bypass the daily limit.**
