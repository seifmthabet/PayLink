## 1. Problem Summary

In Egypt, paying a monthly utility bill is still more tedious than it should be. People queue at biller offices, travel to pay-points, or rely on shops that handle payments manually. Meanwhile, the companies that issue bills (electricity, water, mobile, internet) want payments to arrive quickly, correctly, and without chasing customers.

PayLink is a backend platform that sits between the people who owe money and the companies owed it. A customer keeps money in a digital wallet and can look up a bill, see exactly what it will cost including PayLink's fee, and pay it in a few taps, either through the mobile app or through a PayLink agent at a local shop.

The real difficulty is not moving the money in the happy case. It is that PayLink **holds other people's money**, and the systems it depends on are unreliable and inconsistent. Billers speak different protocols (JSON, XML, asynchronous callbacks, daily batch files), respond at different speeds, and sometimes fail or stay silent. Networks drop, apps resend requests, and two payments can hit the same wallet at the same instant. In each of these situations the system must still guarantee that:

- a customer is **never charged twice** and never charged for a payment the biller did not receive;
- a wallet balance **never goes negative** and can always be explained from a history of entries;
- an uncertain payment (for example, a biller that did not answer in time) is **never refunded blindly**, because the biller may still have received it;
- every difference between PayLink's records and the biller's records is **found and surfaced** to a human.

PayLink also has to stay commercially healthy: it earns a service fee per payment and pays agents a commission, so those amounts must be calculated consistently and traceably. Finally, it must be easy to add new billers or absorb a biller's API change without rewriting the whole system, and it must cope with the busiest days of the month.

**In one sentence:** PayLink lets people pay everyday bills quickly from a wallet while guaranteeing that money is handled correctly, even when billers, networks, or messaging providers fail.

## 2. Who It Is For (Stakeholders)

|Stakeholder|Who they are|What they need from PayLink|What worries them|
|---|---|---|---|
|**Customer**|An individual who pays household bills from their wallet|A fast, clear payment: see the bill and total cost before paying, get confirmation, and see their balance and history|Being double-charged, losing money on a failed payment, not knowing whether a payment went through|
|**Agent**|A shop owner with a PayLink terminal who pays bills on behalf of customers, often in cash|Quick payments at the counter and commission credited reliably when a payment completes|Unpaid commission, a customer's payment failing while cash has already changed hands, slow terminals causing queues|
|**Biller**|A utility or telecom company (electricity, water, mobile, internet)|Payments that arrive correctly, once, with a matching daily settlement|Duplicate or missing payments, mismatched records, being overloaded or being sent payments they must reject|
|**Support employee**|PayLink staff who handle customer complaints and investigate payments|To find any payment by reference, see its full history, block or unblock accounts, and review reconciliation differences|Having no trail to explain what happened; ambiguous payment states with no clear next step|
|**Admin**|PayLink staff who configure the platform|To add, edit, or disable billers and services, and change fees and limits without redeploying; to view daily totals|Misconfiguration affecting live payments; changes with no record of who made them|
|**Regulator**|The financial authority overseeing payment and wallet companies|Evidence that customer funds are safe, traceable, and auditable; every money movement recorded with who, when, and why|Missing audit trails, unexplained balances, weak fraud controls|
|**Management**|PayLink's leadership and business owners|A platform that is correct with money, cheap to extend with new billers, and ready for peak load; visibility of revenue (fees) and costs (commissions)|Financial loss, reputational damage from payment errors, slow delivery of new billers, outages on busy days|

## 3. User Stories

### US-01 – Register a New Customer

Priority: Must
Related Requirement: FR-1

#### User Story

- As a new customer, I want to create a PayLink account so that I can use the wallet and bill-payment services.

#### Acceptance Criteria

- Given that I am not registered in PayLink, When I submit valid registration information, (Unique Identifier and Email and phone number verifications) Then the system should create my customer account successfully.
- Given that my account has been created, When the registration process is completed, Then the system should assign me the Basic verification level. Transaction limits are configured by an administrator; transactions fail closed until all Basic and Verified limits are configured.

### US-02 – Prevent Duplicate Customer Registration

Priority: Must
Related Requirement: FR-1

#### User Story

- As a PayLink system, I want to prevent duplicate customer accounts so that each customer has a unique account.

#### Acceptance Criteria

- Given that a customer is already registered using a specific identifier, When another registration request uses the same identifier, Then the system should reject the request and return a clear error message.
- Given that the submitted identifier is not already registered, When the customer submits the registration form, Then the system should allow the registration process to continue.

### US-03 – Upgrade to Verified Level

Priority: Should
Related Requirement: FR-2

#### User Story

- As a Basic customer, I want my account to be upgraded to the Verified level so that I can benefit from higher transaction limits.

#### Acceptance Criteria

- Given that I have a Basic account, When my account is successfully upgraded, Then the system should change my verification level to Verified.
- Given that my account has the Verified level, When the system checks my transaction limits, Then it should apply the limits configured for Verified customers.

### US-04 – Keep Basic Limits Until Upgrade

Priority: Should
Related Requirement: FR-2

#### User Story

- As a PayLink system, I want to ensure that customers keep their Basic transaction limits until they are upgraded so that verification levels are enforced correctly.

#### Acceptance Criteria

- Given that a customer has the Basic verification level, When the system checks their transaction limits, Then it should apply the Basic limits.
- Given that a customer's upgrade has not been completed, When they attempt a transaction that exceeds their Basic limit, Then the system should reject the transaction according to the applicable limit rules.
- Daily quotas use the Africa/Cairo calendar day and count INITIATED, FUNDS_HELD, SENT_TO_BILLER, UNKNOWN and COMPLETED payments; REJECTED, FAILED and REFUNDED payments are excluded.
- No Basic or Verified limits are seeded by default. An administrator must configure all six limits before any payment can be reserved.

### US-05 – View Available Wallet Balance

Priority: Must
Related Requirement: FR-3

#### User Story

- As a customer, I want to view my available wallet balance so that I know how much money I can currently spend.

#### Acceptance Criteria

- Given that I am logged in and have a wallet, When I request my wallet balance, Then the system should display my available balance.
- Given that my wallet has no available funds, When I view my wallet balance, Then the system should display an available balance of zero.

### US-06 – View Held Wallet Balance

Priority: Must
Related Requirement: FR-3

#### User Story

- As a customer, I want to view the amount of money held in my wallet so that I know how much money is temporarily reserved for pending transactions.

#### Acceptance Criteria

- Given that some funds are held for pending transactions, When I request my wallet balance, Then the system should display the held amount separately from the available balance.
- Given that no funds are currently held, When I view my wallet balance, Then the system should display a held balance of zero.

### US-07 – View Wallet Transaction History

Priority: Must
Related Requirement: FR-3

#### User Story

- As a customer, I want to view my wallet transaction history so that I can track my previous financial activities.

#### Acceptance Criteria

- Given that I have performed wallet transactions, When I request my transaction history, Then the system should display my recorded transactions.
- Given that I have not performed any transactions, When I request my transaction history, Then the system should display an empty transaction history.

### US-08 – Top Up Wallet Using a  Card

Priority: Must
Related Requirement: FR-4

#### User Story

- As a customer, I want to add money to my wallet using a  card payment so that I can fund my wallet and pay bills.

#### Acceptance Criteria

- Given that I have a valid wallet, When I submit a valid top-up request using the  card method, Then the system should process the simulated payment and increase my wallet balance if it succeeds.
- Given that the  card payment fails, When the top-up request is processed, Then the system should not increase my wallet balance and should return a failure result.

### US-09 – Top Up Wallet Through an Agent

Priority: Must
Related Requirement: FR-4

#### User Story

- As a customer, I want to add money to my wallet through a PayLink agent so that I can fund my wallet using cash.

#### Acceptance Criteria

- Given that I have a valid wallet and an agent is performing a cash top-up, When the agent submits a valid top-up request, Then the system should increase my wallet balance by the successfully processed amount.
- Given that the agent submits an invalid top-up request, When the system validates the request, Then the system should reject it and should not increase my wallet balance.

### US-10 – Record Every Wallet Balance Change

Priority: Must
Related Requirement: FR-5

#### User Story

- As a PayLink system, I want every wallet balance change to create a ledger entry so that all financial activities are recorded and auditable.

#### Acceptance Criteria

- Given that a customer's wallet balance changes because of a successful transaction, When the transaction is processed, Then the system should create a corresponding ledger entry.
- Given that a wallet balance changes, When the system records the financial operation, Then the ledger entry should contain the information needed to identify the wallet, amount, transaction type, and related transaction.

### US-11 – Calculate Wallet Balance From Ledger Entries

Priority: Must Related
Requirement: FR-5

#### User Story

- As a PayLink system, I want to calculate wallet balances using ledger entries so that wallet balances accurately represent recorded financial activities.

#### Acceptance Criteria

- Given that a wallet has multiple ledger entries, When the system calculates its balance, Then it should calculate the balance using those ledger entries.
- Given that a new valid ledger entry is recorded, When the wallet balance is requested, Then the calculated balance should reflect that entry.

### US-12 – Admin Authorities

Priority: Must Related
Requirement: FR-6

#### User Story

- As an admin, I want to add, edit, and disable billers or services, so that the catalog accurately reflects active billers, required inputs, and allowed amount limits.

#### Acceptance Criteria

- Given a logged-in admin with valid biller details (name, service type, required input fields, min/max amounts). When the admin creates a new biller or service, then it is saved in the Biller Catalog and becomes available to manage.
- Given an existing biller or service. When the admin edits its configuration (such as required input fields or min/max amounts) and saves, then subsequent inquiries and payments use the updated configuration.
- Given an active biller or service. When the admin disables it, then customers can no longer initiate new payments for it and receive a clear message that it is unavailable.

### US-13 – View Billers and Required Input Fields

Priority: Must Related
Requirement: FR-7

#### User Story

- As a customer, I want to view the list of available billers and the input fields each requires so that I know which billers I can pay and what details I need to provide.

#### Acceptance Criteria

- Given a customer requests the list of billers. When the Biller Catalog responds, then active billers and services are returned along with their required input fields (e.g., meter number, phone number) and min/max payment limits.
- Given a biller or service is disabled. When a customer fetches the biller list, then disabled items are not offered as selectable payment options.

### US-14 – Bill Inquiry with Amount, Fee, and Total

Priority: Must Related
Requirement: FR-8

#### User Story

- As a customer, I want to run a bill inquiry and see the bill amount, service fee, and total before paying so that I know the exact cost before confirming payment.

#### Acceptance Criteria

- Given a customer selects an active biller and provides valid required input fields (such as a meter number). When the customer runs a bill inquiry, then the system queries the biller and displays the bill amount, calculated service fee, and total payable amount before payment.
- Given a biller does not support live inquiry (such as NetCo batch mode) or returns an invalid account/meter error. When the inquiry runs, then the system handles it cleanly and returns a clear status or error message without charging the wallet.

### US-15 – Pay a bill from the wallet

Priority: Must Related
Requirement: FR-9

#### User Story

- As a customer, I want to pay a bill from my wallet, so that I don't have to queue or pay in cash.

#### Acceptance Criteria

- **Successful payment:** Given I have run a bill inquiry and seen the amount, the fee and the total, and my available balance covers the total. When I confirm the payment, then the payment is created in Initiated, passes through FundsHeld and SentToBiller, and ends in Completed when the biller confirms. And the held amount becomes a final charge.
- **Insufficient funds:** Given my available balance is less than the total. When I confirm the payment, then the payment becomes Rejected. And no hold is made and the biller is not called.
- **Concurrent payments on one wallet (hard case 4):** Given two payments from the same wallet arrive at the same moment and the balance covers only one. When both are processed, then exactly one proceeds and the other becomes Rejected. And the available balance never goes below zero.

### US-16 – Repeated request returns the original result

Priority: Must Related
Requirement: FR-10

#### User Story

- As a customer on a slow network, I want a repeated request to have the same effect as the first, so that I am never charged twice.

#### Acceptance Criteria

- **Duplicate of a completed payment (hard case 1):** Given a payment request with idempotency key K was already processed and reached Completed. When the same request with key K is sent again, then the system returns the original result. And no new payment is created, no new hold is made, and the biller is not called again.
- **Duplicate of a payment that did not succeed:** Given a request with key K ended in Rejected or Failed. When the same key K is sent again, then the original result is returned. And no new payment is created and no new hold is made.
- **Duplicate while the original is still being processed:** Given a request with key K is still in progress, for example SentToBiller or Unknown. When the same key K is sent again, then no second payment is created and no second hold is made. And the biller receives the payment only once.
- **New key:** Given a request carries a key not seen before. When it is sent, then it is processed as a new payment.

### US-17 – Payment follows only the allowed life cycle

Priority: Must Related
Requirement: FR-11

#### User Story

- As the company, I want every payment to be in exactly one state and to move only along the defined transitions, so that the money and the payment record never disagree.

#### Acceptance Criteria

- **Allowed transitions:** Given a payment in any state. When an event occurs, then only these transitions are possible:

|              |                                                            |              |
| ------------ | ---------------------------------------------------------- | ------------ |
| **From**     | **Event**                                                  | **To**       |
| Initiated    | Fraud checks pass and wallet has enough funds              | FundsHeld    |
| Initiated    | Fraud check fails or funds are insufficient                | Rejected     |
| FundsHeld    | Request sent to biller                                     | SentToBiller |
| SentToBiller | Biller confirms                                            | Completed    |
| SentToBiller | Biller refuses                                             | Failed       |
| SentToBiller | No answer within the timeout                               | Unknown      |
| Unknown      | Biller later confirms (callback, retry or settlement file) | Completed    |
| Unknown      | Biller later refuses, or reconciliation finds no payment   | Failed       |
| Failed       | Hold released to the wallet                                | Refunded     |

- **Disallowed transition:** Given a payment in a state. When an event would cause a transition not in the table, for example Initiated to Completed, then the transition is refused and the payment stays in its current state.
- **Final states:** Given a payment in Completed, Rejected or Refunded. When any further event arrives, then the state does not change.
- **Exactly one state:** Given any payment. When its state is read at any time, then it is in exactly one of the states above.

### US-18 – Funds are held before the biller is called

Priority: Must Related
Requirement: FR-12 (hold)

#### User Story

- As a customer, I want my money reserved before the biller is contacted, so that a payment is never sent without the funds being secured.

#### Acceptance Criteria

- **Hold comes first:** Given fraud checks pass and my available balance covers the total. When the payment is processed, then the total is moved from my available balance to my held balance, and the payment is in FundsHeld. And only after that is the request sent to the biller.
- **Held money is not spent:** Given the payment is in FundsHeld, SentToBiller or Unknown. When I view my wallet, then the amount appears in the held balance and not as a final charge.
- **Hold cannot be made:** Given the funds cannot be moved to held. When the payment is processed, then the payment becomes Rejected and the biller is never called.
- **Hold becomes a charge on confirmation:** Given the biller confirms. When the payment becomes Completed, then the held amount becomes a final charge.
- **Timeout keeps the money held (hard case 2):** Given the biller does not answer within the timeout. When the payment becomes Unknown, then the money stays held and is not refunded automatically. And the customer is told the payment is being processed.

### US-19 – Held funds are released if the payment fails

Priority: Must Related
Requirement: FR-12 (release)

#### User Story

- As a customer, I want my held money returned when a payment fails, so that I am never charged for a payment the biller did not receive.

#### Acceptance Criteria

- **Biller refuses (hard case 3):** Given a payment in SentToBiller and the biller refuses, for example with an error code. When the payment becomes Failed, then the held amount is released back to my available balance and the payment becomes Refunded. And the customer is told the reason (the SMS content itself falls under FR-22).
- **Unknown later resolves as failed:** Given a payment in Unknown. When the biller later refuses, or reconciliation finds no payment, and the payment becomes Failed, then the hold is released and the payment becomes Refunded.
- **Unknown later resolves as confirmed:** Given a payment in Unknown. When the biller later confirms, then the payment becomes Completed and the hold becomes a final charge. And no money is released.
- **No release without certainty:** Given a payment in Unknown. When no confirmation or refusal has yet been received, then the hold is not released.
- **Release happens once:** Given a payment already Refunded. When a further failure or release event arrives, then the money is not returned a second time.

### US-20 – Timeout to Unknown State and Retry Rules

Priority: Must
Related Requirement: FR-13

#### User Story

- As a customer (and system), I want a payment that times out while waiting on a biller to transition to Unknown and be re-queried according to the retry schedule so that funds are not prematurely refunded or lost while confirmation is pending.

#### Acceptance Criteria

- Given a payment is in SentToBiller state. When a live biller does not respond within the configured timeout (10 seconds), then the payment transitions to Unknown, the held funds remain held (not automatically refunded), and the customer is informed the payment is being processed.
- Given a payment is in Unknown state. When the retry scheduler runs, then it re-queries the biller up to 3 times (after 1, 5, and 15 minutes) before waiting for reconciliation.
- Given a retry or later confirmation succeeds for an Unknown payment. When the biller confirms payment, then the payment transitions to Completed and the hold becomes a final charge.

### US-21 – Asynchronous Callbacks and Duplicate Handling

Priority: Must
Related Requirement: FR-14

#### User Story

- As a system, I want to accept asynchronous callbacks from TopUpNet and ignore duplicate callbacks so that a payment completes once even if callbacks arrive more than once.

#### Acceptance Criteria

- Given a TopUpNet payment was initially accepted asynchronously and is awaiting final status. When TopUpNet sends a "success" callback, then the payment transitions to Completed and the held balance is finalized.
- Given a TopUpNet payment has already been finalized via a "success" callback. When TopUpNet sends a duplicate "success" callback for the same payment, then the duplicate callback is ignored, logged, and does not charge or credit the wallet a second time.
- Given TopUpNet sends a "failed" callback for a pending/unknown payment. When the callback is processed, then the payment transitions to Failed and the held funds are released back to the available balance.

### US-22 – Support Multiple Billers with Different Formats

Priority: Must
Related Requirement: FR-15

#### User Story

- As a system (and customer), I want to integrate with multiple billers using different protocols and data formats (ElectroCo, AquaCo, TopUpNet, with NetCo batch optional) through dedicated adapters so that the core payment flow remains consistent across billers.

#### Acceptance Criteria

- Given a payment is routed to ElectroCo (REST/JSON), AquaCo (SOAP-style XML over HTTP), or TopUpNet (asynchronous REST/JSON with callback). When the Biller Integration module invokes the corresponding adapter, then protocol-specific request/response translation and error handling are isolated inside that adapter.
- Given AquaCo rejects a payment with a biller error code (such as exceeding the bill amount). When the adapter processes the response, then the payment moves to Failed, the hold is released, and the failure reason is surfaced clearly.

### US-23 – Free Calculation Rules Including Promotions

Priority: Must
Related Requirement: FR-16

#### User Story

- As a customer (and PayLink), I want service fees to be calculated using exact decimal math according to configured biller rules and active promotion periods so that charges are accurate and auditable.

#### Acceptance Criteria

- Given a payment for electricity or water outside a promotion period. When the fee is calculated, then a fixed fee of 2.50 EGP is applied using exact decimal arithmetic.
- Given a payment for mobile top-up outside a promotion period. When the fee is calculated, then the fee is 1.5% of the amount with a minimum of 1.00 EGP.
- Given a payment for internet outside a promotion period. When the fee is calculated, then a tiered fee is applied (2.00 EGP up to 200.00 EGP, and 4.00 EGP above 200.00 EGP).
- Given a configured promotion is active (current date within start and end dates) for a chosen biller. When a payment is made to that biller, then the service fee is 0.00 EGP.

### US-24 – Agent Pays on Behalf of a Customer

Priority: Should
Related Requirement: FR-17

#### User Story

- As an agent, I want to make a payment on behalf of a customer, so that I can complete the customer's payment and earn commission.

#### Acceptance Criteria

- Given an agent is making a payment on behalf of a customer, When the agent submits the payment on the customer's behalf, Then the payment is made on behalf of that customer and the agent earns commission.

### US-25 – Reject Payments Above the Applicable Limits

Priority: Must
Related Requirement: FR-18

#### User Story

- As a payment requester, I want payments that exceed the single-payment limit or the daily limit to be rejected with a clear reason, so that I understand why the payment cannot proceed.

#### Acceptance Criteria

- Given a requested payment is above the single-payment limit, When the payment is submitted, Then the payment is rejected and a clear reason is provided.
- Given a requested payment would exceed the daily limit, When the payment is submitted, Then the payment is rejected and a clear reason is provided.

### US-26 – Block an Account After Excessive Payment Activity

Priority: Should
Related Requirement: FR-19

#### User Story

- As the system, I want to block an account when it makes more than five payments within 60 seconds, so that the specified excessive payment activity results in a temporary account block.

#### Acceptance Criteria

- Given an account has made five or fewer payments within a 60-second period, When another payment is made and the total does not exceed five payments in that period, Then the condition for blocking under this requirement is not met.
- Given an account makes more than five payments within 60 seconds, When the payment activity exceeds that threshold, Then the account is blocked for 10 minutes.

### US-27 – Search for a Payment and View Its Full History

Priority: Must
Related Requirement: FR-20

#### User Story

- As a support employee, I want to search for a payment by its reference and view its full history, so that I can review the payment's history.

#### Acceptance Criteria

- Given a support employee has a payment reference, When the employee searches using that reference, Then the system displays the matching payment and its full history.

### US-28 – Block and Unblock an Account

Priority: Should
Related Requirement: FR-21

#### User Story

- As a support employee, I want to block and unblock an account, so that I can perform either account action when needed.

#### Acceptance Criteria

- Given a support employee selects an account, When the employee chooses to block the account, Then the account is blocked.
- Given an account is blocked, When the support employee chooses to unblock it, Then the account is unblocked.

### US-29 – Customer Receives Notifications on Payment Outcome

Priority: Must
Related Requirement: FR-22

#### User Story

- As a customer, I want to receive an SMS and a push message on completion and on failure, so that I receive a notification of the payment outcome.

#### Acceptance Criteria

- Given a customer's payment is completed, When the payment reaches completion, Then the customer receives an SMS and a push message.
- Given a customer's payment fails, When the payment reaches failure, Then the customer receives an SMS and a push message.

### US-30 – Retry Failed Notifications

Priority: Should
Related Requirement: FR-23

#### User Story

- As the system, I want failed notifications to be retried 3 times and then marked undelivered, so that failed delivery attempts are handled as specified.

#### Acceptance Criteria

- Given a notification has failed, When the system retries the failed notification, Then the notification is retried 3 times and is then marked undelivered.

### US-31 – Edit Fee and Limit Values Without Redeployment

Priority: Should
Related Requirement: FR-24

#### User Story

- As an admin, I want to edit fee and limit values without redeploying, so that I can change those values without a system redeployment.

#### Acceptance Criteria

- Given fee or limit values need to be changed, When the admin edits the values, Then the fee and limit values are changed without redeploying the system.

### US-32 – Write Money Movements and Admin Actions to an Audit Log

Priority: Must
Related Requirement: FR-25

#### User Story

- As a system stakeholder, I want every money movement and admin action to be written to an audit log, so that these actions are recorded.

#### Acceptance Criteria

- Given a money movement occurs, When the money movement takes place, Then it is written to an audit log.
- Given an admin action occurs, When the admin action is performed, Then it is written to an audit log.

### US-33 – Produce a Daily Reconciliation Report

Priority: Should
Related Requirement: FR-26

#### User Story

- As a stakeholder, I want the system to produce a daily reconciliation report from a settlement file, so that the daily reconciliation report is available.

#### Acceptance Criteria

- Given a settlement file is provided for reconciliation, When the system performs the daily reconciliation, Then the system produces a daily reconciliation report from the settlement file.

### US-34 – Request a Refund for a Completed Payment

Priority: Could
Related Requirement: FR-27

#### User Story

- As a customer, I want to request a refund of a completed payment, so that support can review and approve the request.

#### Acceptance Criteria

- Given a payment has been completed, When the customer requests a refund for that payment, Then a refund request is submitted for support approval.
- Given a refund request has been submitted, When support reviews the request, Then support can approve the refund request.

### US-35 – View Daily Payment and Financial Totals

Priority: Could
Related Requirement: FR-28

#### User Story

- As an admin, I want to view daily totals for payments, fees earned, commissions paid, and failures per biller, so that I can view the specified daily figures.

#### Acceptance Criteria

- Given daily data for payments, fees, commissions, and biller failures is available, When the admin views the daily totals, Then the system displays the total payments, fees earned, commissions paid, and failures per biller.

## 4. Non-functional requirements

| ID   | Quality         | Target                                                                                                                              | Priority |
| ---- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- |
| N-01 | Correctness     | Zero double charges in the duplicate and concurrency tests                                                                          | Must     |
| N-02 | Correctness     | Zero negative balances in the concurrency tests                                                                                     | Must     |
| N-03 | Performance     | 100 payments per second, sustained for 1 minute (about 6,000 payments).                                                             | Must     |
| N-04 | Resilience      | 0 payments to healthy billers fail because of another biller's outage.                                                              | Must     |
| N-05 | Modifiability   | 0 files changed outside the Biller Integration module and configuration files.                                                      | Must     |
| N-06 | Modifiability   | 0 files outside the ElectroCo adapter and config changed for v2<br>                                                                 | Must     |
| N-07 | Auditability    | 100% of money movements have an audit record containing who, when and why.                                                          | Must     |
| N-08 | Testability     | Domain logic is covered by automated tests, and the figure is reported by the pipeline. At least 70% line coverage on domain logic. | Must     |
| N-09 | Money precision | 100% of money uses exact decimal types, never floating point                                                                        | Must     |
| N-10 | Configurability | 0 business-rule values hard-coded in source. FR-24 additionally asks for fee and limit edits without redeploying.                   | Must     |
| N-11 | Deployability   | 1 compose file starts the application, the database and the mock billers. The setup uses 2 commands.                                | Must     |

## AI Questions & Decisions
> During Phase 1 of the PayLink project, We used AI as an assistant to save time and organize my work across tasks such as creating the CI pipeline, writing the README documentation, preparing user stories, designing the use case diagram, and conducting requirements analysis. During the requirements analysis, the AI identified several points needing clarification—specifically regarding customer registration details, verification steps, agent cash top-up workflows, and how wallet balances and holds should be represented in the ledger—as well as an ambiguity between the payment lifecycle treating "Completed" as a final state and FR-27 allowing support-approved refund requests for completed payments. To address these findings, we decided to keep the payment lifecycle unchanged by introducing a separate RefundRequest entity pending team confirmation, while treating the unspecified registration, verification, and top-up details as design decisions to finalize before implementation. Although the AI was helpful throughout this phase, its initial outputs—such as for the CI pipeline and README—often needed adjustments, requiring me to refine my prompts and carefully verify the results against project requirements, which reinforced that AI is a valuable tool that must be paired with thorough human understanding, review, and testing rather than blind reliance.
