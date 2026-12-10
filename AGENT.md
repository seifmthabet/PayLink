# PayLink agent guide

## Project shape

PayLink is a pnpm workspace managed with Turborepo. It currently contains:

- `apps/api`: the NestJS HTTP API. It is ESM (`"type": "module"`) and uses `.js` extensions in relative TypeScript imports.
- `packages/contracts`: shared payment and messaging contracts. Its public entrypoint is `src/index.ts`; package consumers resolve the built files through `package.json` exports.
- `packages/shared-kernel`: framework-agnostic domain primitives, currently `Money` (exact decimal value object), `Clock`, and domain error types.
- `packages/config`: shared TypeScript configuration.
- `docs/requirements.md`: product requirements, stakeholders, and functional requirements (FR-1 to FR-28).
- `docs/adr/`: accepted architecture decision records (`0001`–`0004`).
- `docs/prompt-log.md`: a class/project prompt log, not an authoritative requirements document.

Keep API runtime code in `apps/api`, reusable cross-service types in `packages/contracts`, shared domain primitives in `packages/shared-kernel`, and shared compiler settings in `packages/config`. Avoid duplicating contract shapes inside the API.

## Source guidance

- Follow the root `AGENTS.md`, including its Turborepo guidance. Before changing Turbo configuration or relying on CLI behavior, resolve the installed Turbo package and read its bundled `docs/README.md` and relevant pages.
- For API work, follow `apps/api/AGENTS.md`. The API uses NestJS 12, Vitest (`vi` mocks), and Drizzle ORM; verify version-specific framework and ORM behavior against the installed package documentation or official docs.
- Keep package-specific instructions near the package they govern. This file is a project overview, not a replacement for those instructions.

## Commands

Run commands from the repository root unless a package-specific command is needed:

```sh
pnpm install
pnpm dev
pnpm build
pnpm lint
pnpm check-types
```

For API tests, run from the API package or use the workspace filter:

```sh
pnpm --filter api test
pnpm --filter api test:e2e
```

For contracts, use `pnpm --filter @repo/contracts build` and `pnpm --filter @repo/contracts check-types`. When a workspace consumer needs contracts, make sure the contracts package is built first or use the configured Turbo dependency graph.

For shared-kernel, use `pnpm --filter @repo/shared-kernel test`, `pnpm --filter @repo/shared-kernel check-types`, and `pnpm --filter @repo/shared-kernel build`.

## Implementation notes

- The API is ESM; preserve `.js` suffixes on relative imports and avoid CommonJS-only globals such as `__dirname`.
- `apps/api/src/main.ts` starts the Nest app; `apps/api/src/app.module.ts` composes modules. Keep feature behavior in focused Nest modules/services rather than growing the starter controller.
- API unit tests live beside source as `*.spec.ts`; end-to-end tests live under `apps/api/test/` and use Vitest.
- The payment aggregate lives in `apps/api/src/modules/payments/domain`. All status changes go through `Payment.apply` and the transition table in `payment-transition-table.ts`; do not mutate status directly.
- Biller outcomes (sync response, callback, re-query, reconciliation) must go through `BillerOutcomeHandler.applyBillerOutcome` in `apps/api/src/modules/payments/application`. It locks the payment row, guards the save by version and status, and settles the wallet, ledger, audit and outbox in the same transaction. Do not add a second outcome path that calls `Payment.apply` and the wallet adapters directly.
- `GET /v1/payments/{reference}` and `GET /v1/support/payments/{reference}` go through `GetPaymentByReferenceService` and `PaymentQueryPort` in `apps/api/src/modules/payments`. Ownership is a SQL predicate, never a post-fetch check; an unknown reference and another owner's payment return the same 404. Cross-module history data comes from the `wallets`, `outbox` and `biller-catalog` ports, never from their Drizzle schemas. Channel visibility lives only in `payment-query.mapper.ts`.
- `packages/contracts` is a separately built package. Keep its runtime/build format and declaration output consistent with its package exports; its build currently emits CommonJS and `.d.ts` files.
- Treat payment status, event envelope, ports, and adapter interfaces as cross-service contracts. Make changes additive when possible, and update consumers together when a breaking change is required.
- Do not add new infrastructure dependencies until checking whether the installed NestJS packages already provide the needed capability; the API guidance lists relevant first-party modules.

## Verification

Use focused checks for the changed package or behavior. For a contract change, build and type-check `@repo/contracts`, then type-check affected consumers. For API behavior, run the relevant Vitest unit test and e2e test only when the changed behavior crosses the HTTP boundary. Follow any test instructions in the task; do not expand a focused change into an unrelated test suite.

## Skills

Skills live under `.agents/skills/` and are committed with the project. `paylink-contracts` covers shared contract changes. The six official NestJS skills from [nestjs/agent-skills](https://github.com/nestjs/agent-skills) cover framework setup, HTTP features, auth, persistence, testing, and production concerns. They are compatible with the API's NestJS 12 stack. Refresh them with `npx @nestjs/skills add`; review upstream changes before updating the committed copies.
