# Strategy Pattern – Fees Module

## 1. Description

The **Strategy Pattern** is a behavioral design pattern that defines a family of algorithms, encapsulates each algorithm in a separate class, and makes them interchangeable.

Instead of implementing all fee-calculation rules inside one large class using multiple conditional statements, each fee-calculation algorithm is implemented independently behind a common interface.

The Fees Module uses this pattern to calculate service fees for different biller services while keeping the fee calculation logic flexible, extensible, and maintainable.

---

## 2. Context

PayLink supports several bill-payment services, including:

- Electricity bills.
- Water bills.
- Mobile top-ups.
- Internet bills.

Each service has a different fee-calculation policy:

| Service | Fee Policy |
|---|---|
| Electricity | Fixed fee of 2.50 EGP |
| Water | Fixed fee of 2.50 EGP |
| Mobile Top-up | 1.5% of the payment amount, with a minimum fee of 1 EGP |
| Internet | 2 EGP for amounts up to 200 EGP, and 4 EGP for amounts above 200 EGP |
| Promotional Biller | Zero fee during a configurable promotional period |

Additionally, PayLink must support future changes to fee policies without introducing unnecessary modifications to the existing payment-processing logic.

Implementing all these rules in a single service using multiple `if/else` or `switch` statements would make the code increasingly difficult to maintain as new policies are introduced.

Therefore, a design is needed to separate fee-calculation algorithms and allow the appropriate algorithm to be selected at runtime.

---

## 3. Suggested Solution

Apply the **Strategy Pattern** by defining a common fee-calculation interface and implementing each fee policy as a separate strategy.

### Main Components

**1. FeeStrategy**

A common interface implemented by all fee-calculation strategies.

It defines the contract for calculating a service fee.

**2. FixedFeeStrategy**

Calculates a fixed fee regardless of the payment amount.

Used for electricity and water services.

**3. PercentageFeeStrategy**

Calculates a percentage of the payment amount while enforcing a minimum fee.

Used for mobile top-ups.

**4. TieredFeeStrategy**

Calculates the fee based on the payment amount and predefined tiers.

Used for internet bills.

**5. PromotionalFeeStrategy**

Returns zero service fee when the configured promotional conditions are satisfied.

**6. FeeCalculator (Context)**

Receives the selected strategy and delegates fee calculation to it without knowing the internal calculation algorithm.

### Conceptual Structure

```text
                  FeeStrategy
                       |
          +------------+------------+
          |            |            |
     FixedFee     Percentage     TieredFee
     Strategy      Strategy      Strategy
          |
    PromotionalFee
      Strategy

             FeeCalculator
                   |
          Uses FeeStrategy
```

*Note: This diagram illustrates the conceptual relationships. The actual implementation may use a separate strategy class for each policy and a registry or factory to select the appropriate strategy.*

---

## 4. Why We Chose This Pattern

The Strategy Pattern is suitable because PayLink has multiple fee-calculation algorithms that share the same purpose but differ in implementation.

### Benefits

- **Separation of Concerns:** Each strategy is responsible for one fee-calculation policy.
- **Open/Closed Principle:** New fee policies can be introduced by adding new strategies instead of modifying a large conditional block.
- **Maintainability:** Changes to one fee policy do not require changing the other strategies.
- **Testability:** Each calculation algorithm can be tested independently.
- **Flexibility:** The appropriate strategy can be selected at runtime based on the service or biller configuration.

### Trade-offs

- **More Classes:** Each strategy requires its own implementation, increasing the number of classes.
- **Selection Complexity:** The application needs a mechanism, such as a registry or factory, to select the correct strategy.
- **Configuration Management:** Dynamic policies, such as promotional fees, require reliable configuration and date handling.
- **Potential Overengineering:** For a system with only one or two simple fee rules, separate strategies might introduce unnecessary complexity.

For PayLink, these trade-offs are acceptable because different billers and services already have distinct fee policies, and additional policies are expected.

---

## 5. How We Applied It in PayLink

The Strategy Pattern is applied inside the Fees Module.

Each fee policy is encapsulated in a separate strategy that implements the common `FeeStrategy` interface.

### Step 1: Define the Common Interface

Define a common contract for all fee strategies.

```typescript
interface FeeStrategy {
  calculate(amount: Money): Money;
}
```

The interface uses the shared `Money` value object to ensure accurate monetary calculations without floating-point arithmetic.

### Step 2: Implement the Fee Strategies

Each strategy implements its own calculation algorithm.

**Fixed Fee Strategy**

Returns a predefined fixed amount.

```text
Electricity: 2.50 EGP
Water:       2.50 EGP
```

**Percentage Fee Strategy**

Calculates a percentage of the payment amount and applies the minimum fee.

```text
fee = max(amount × 1.5%, 1 EGP)
```

**Tiered Fee Strategy**

Selects the fee based on the payment amount.

```text
If amount <= 200 EGP:
    fee = 2 EGP
Else:
    fee = 4 EGP
```

**Promotional Fee Strategy**

Returns zero when the payment belongs to the configured biller and falls within the promotional period.

The promotion's biller, start date, and end date should be supplied through configuration rather than hardcoded into the calculation algorithm.

### Step 3: Select the Appropriate Strategy

The application selects the strategy according to the service type, biller configuration, and applicable promotional policy.

A registry or factory can be used to resolve the appropriate strategy.

The fee-calculation context delegates the calculation to the selected strategy.

### Step 4: Return the Calculated Fee

The Fees Module returns the calculated fee to the calling application use case.

The Payment Processing Module can then use the fee when calculating the total amount to be held from the customer's wallet.

```text
Total Payment Amount = Bill Amount + Service Fee
```

The Fees Module calculates fees only. It does not modify wallet balances, create ledger entries, or execute payments.

### Step 5: Agent Commission

PayLink also pays agents a commission equal to 40% of the service fee when a payment completes.

The commission calculation is a separate business responsibility from the fee-calculation strategy.

The payment completion flow should coordinate commission calculation and crediting through the appropriate application use cases and ledger operations.

---

## 6. Alternative Solutions

### A. Conditional Statements (if/else or switch)

All fee policies could be implemented inside one service using conditional statements.

**Advantages:**
- Simple initial implementation.
- Fewer classes and interfaces.
- Suitable for a very small number of stable fee rules.

**Disadvantages:**
- The service becomes increasingly complex as new fee policies are added.
- Adding a new policy requires modifying existing conditional logic.
- Harder to test individual algorithms independently.
- Can violate the Open/Closed Principle.

**Why we did not choose it:**

PayLink has several different fee policies and may introduce additional billers and promotional rules. A large conditional service would become harder to maintain.

### B. Inheritance-Based Fee Calculator

A base fee-calculator class could define common behavior, with subclasses overriding the calculation method.

**Advantages:**
- Reuses common behavior.
- Provides a clear class hierarchy.

**Disadvantages:**
- Couples fee implementations to a shared inheritance structure.
- Can become difficult to extend when policies have different or changing behavior.
- Runtime interchangeability is less explicit than with a strategy interface.

**Why we did not choose it:**

The fee algorithms are independent alternatives rather than specialized versions of one complex base algorithm. Composition through a strategy interface is more suitable.

### C. Database-Driven Fee Rules

Fee policies could be stored as configurable rules in the database and evaluated by a generic rule engine.

**Advantages:**
- Fee configuration can change without deploying new code.
- Useful when business teams frequently modify pricing rules.
- Supports highly dynamic pricing requirements.

**Disadvantages:**
- Requires a rule-evaluation engine or interpreter.
- More complex validation and testing.
- Can make business logic harder to understand and debug.
- Not every algorithm can be represented cleanly as simple configuration.

**Why we did not choose it:**

For the current PayLink requirements, the number of fee policies is limited and their algorithms are known. Separate strategies provide a simpler and more explicit design.

---

## 7. Conclusion

The Strategy Pattern provides a flexible and maintainable way to implement PayLink's different fee-calculation policies.

By encapsulating each algorithm independently and selecting the appropriate strategy at runtime, the Fees Module avoids large conditional blocks, supports extension, and allows each fee policy to be tested separately.

This design also preserves modular boundaries: the Fees Module calculates fees, while Payment Processing coordinates the payment and Wallet/Ledger handle financial movements.

The pattern is a good fit for PayLink because its fee policies differ by service and are expected to evolve as the system grows.