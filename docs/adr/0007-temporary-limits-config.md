# 0007. Temporary typed-config limits until the settings module

- Status: Accepted
- Date: 2026-12-06

## Context

#33 requires limits to be read from settings. #37 is the settings module that provides runtime-editable limits, but #37 depends on the audit module and is not part of the #33 → #34 → #35 sequence.

Hardcoding Basic/Verified limits inside registration or verification would violate the “no business values scattered in source” rule and would make #37 a rewrite. Waiting for #37 would block #33.

## Decision

### 1. Keep a `LimitsProvider` port

```text
LimitsProvider.getLimits(verificationLevel: VerificationLevel): Limits
Limits { singlePaymentLimit, dailyLimit }
```

The port lives in `src/modules/settings/application/limits.port.ts`. Consumers depend on the port, never on the concrete source.

### 2. Use a clearly marked temporary adapter

`TemporaryConfigLimitsProvider` reads typed config from `src/config/limits.config.ts` with environment overrides.

The adapter header must contain:

```text
/**
 * TEMPORARY (#37): limits are read from typed config until the
 * runtime-editable settings module lands. Replace this adapter with the
 * DB-backed implementation, delete the config keys, and keep the
 * LimitsProvider contract unchanged. Do not add new business rules here.
 */
```

The class name and the comment make the replacement point obvious.

### 3. #33 reads; it does not enforce

Registration, login and `GET /v1/auth/me` can read the limits for the account's verification level. Actual enforcement belongs to:

- #43 (fraud rule chain and amount limits);
- #16 (daily limit inside the locked wallet transaction);
- #56 (pay orchestrator).

#33 must not reject a payment or a top-up based on these values.

### 4. #37 replaces the adapter

#37 adds the DB-backed configuration table, the admin endpoint, caching and the audit row for each change. The `LimitsProvider` contract does not change, so consumers do not move.

## Consequences

- #33 is unblocked without building half of #37.
- Limits are centralized in one config file instead of being scattered.
- Runtime editing is not available until #37; changing a limit requires a redeploy in the meantime.
- The temporary adapter is easy to find and delete.

## Alternatives considered

- **Build the settings table in #33** — rejected: expands #33 and duplicates #37.
- **Hardcode limits in the domain** — rejected: violates N-10 and hides business values.
- **Block #33 on #37** — rejected: breaks the requested sequence.
