# PayLink web demo script

A repeatable click path for the university demo. Everything here uses the MSW
mocks, so no backend is required. Reload the page between scenarios to reset
the in-memory data and the wallet balance.

## Start

From the repository root:

```sh
pnpm install
VITE_USE_MOCKS=true pnpm --filter @paylink/web dev
```

Open `http://localhost:5173`.

Sign in as `customer@example.com` with password `password123`. The wallet starts
at **350.00 EGP**. The sidebar has Wallet, Pay a bill and Payments.

## 1. Successful payment (`10000001`)

1. Sidebar → **Pay a bill**.
2. Choose **ElectroCo**, then **Prepaid meter**, then **Continue**.
3. Meter number: `10000001`, then **Continue**.
4. Review shows bill **180.00**, fee **5.00**, total **185.00**, with a price
   expiry time.
5. Click **Pay now**.

Result: **Payment complete**, with a reference such as
`PL-2026-0000000X`, the amount, fee and total. Focus moves to the result
region. **View payment** opens the detail page; the status is **Paid** and the
timeline lists the events.

Wallet: reload the Wallet page; available balance is now **165.00** (the
payment and its fee were charged once).

## 2. Refunded failure (`10000003`)

1. Pay a bill → **ElectroCo** → **Prepaid meter** → **Continue**.
2. Meter number: `10000003`, then **Continue**, then **Pay now**.

Result: **Payment refunded** and “Your money was returned to your wallet.”
**View payment** shows the **Refunded** tag. The wallet is unchanged.

For an immediate hard failure, repeat the same path with meter `10000002`. The
result is **Payment failed** with the biller's reason. It also does not charge
the wallet.

## 3. A 202 that completes by itself (`10000098`)

1. Pay a bill → **ElectroCo** → **Prepaid meter** → **Continue**.
2. Meter number: `10000098`, then **Continue**, then **Pay now**.

Result: **Payment processing** (“Your money is held”). After about 1.5s the app
opens the payment detail page automatically. The detail starts as
**Processing** and the header says it is updating. The mock completes the
payment after 3s; the next poll (about 4s after opening) changes the tag to
**Paid** without a reload and the wallet is charged once.

## 4. Double-click protection (one payment)

1. Pay a bill → **ElectroCo** → **Prepaid meter** → **Continue**.
2. Meter number: `10000001`, then **Continue**.
3. On the Review step, double-click **Pay now** as fast as possible.

Result: one **Payment complete** screen, one reference, and exactly one new row
on **Payments**. The button disables while the request is pending and the
request carries one `Idempotency-Key`, so the mock does not create a duplicate.
The wallet is charged once (185.00).

## 5. Rejected payments (nothing charged)

- Meter `10000099`: the biller refuses the meter. The result is **Payment not
  completed**, “Nothing was charged,” plus a request ID.
- Top-up daily limit: Pay a bill → **TopUpNet** → **Mobile top-up** →
  Continue, mobile number `01012345678`, top-up amount `9999.00`, Continue,
  Pay now. The result is **Payment not completed** with the daily-limit reason.

## 6. Support and admin (role demos)

Log out from the account block at the bottom of the sidebar.

**Support:** sign in as `support@example.com` / `password123`.

1. **Support** → Payment reference `PL-2026-00000042` → **Search**.
2. The result shows the **Paid** status, amounts, history, ledger entries and
   notifications. Search `PL-2026-NOPE` to show the friendly not-found message.
3. Under **Account access**, user ID
   `11111111-1111-4111-8111-111111111111`, reason `Demo block`, then **Block
   account** → confirm inline. The toast shows the masked phone
   (`•••••678`); the mock account is now blocked. Repeat with **Unblock
   account** to restore it.

**Admin:** sign in as `admin@example.com` / `password123`.

1. **Admin** → **Billers** → **Disable** ElectroCo → confirm. The tag changes
   to **Disabled** and a success toast appears.
2. **Fee rules** → edit the ElectroCo fixed fee and save; **Saved** appears.
   Enter `abc` and save to show the inline validation error.
3. **Daily totals** shows today's mock totals and a biller breakdown.

## Keyboard-only check

Tab through each screen and confirm the focus ring is visible. On the login and
top-up forms, every input has a label. After **Pay now**, focus lands on the
result region; status changes on a processing payment are announced through an
`aria-live` region. Tags always include text, so colour is never the only
signal.
