---
name: paylink-contracts
description: Create or change shared PayLink payment, event, queue, and adapter contracts in packages/contracts, including their package exports and generated declarations.
---

# PayLink shared contracts

Use this skill when a change affects types or constants shared between PayLink services, or the build and public exports of `@repo/contracts`. Do not use it for API-only implementation changes that do not alter a shared contract.

## Project context

- Shared definitions live in `packages/contracts/src/`; `src/index.ts` is the public barrel.
- The package publishes `dist/index.js` and `dist/index.d.ts` through its `package.json` entrypoints. It currently builds CommonJS output and declarations.
- Payment and messaging contracts must be usable across service boundaries. Keep transport-specific implementation details out of shared interfaces unless the contract explicitly requires them.
- `docs/requirements.md` is empty. Confirm business semantics from the user or other authoritative project documentation before encoding them; do not invent payment states, event payload requirements, or retry behavior.

## Workflow

1. Read the existing contract types, package exports, and every affected consumer before editing. Preserve established names and wire formats unless the task explicitly calls for a breaking change.
2. Define shared types in the contracts package and export them through `src/index.ts`. Keep payloads specific enough to be useful to producers and consumers, and use the established envelope fields when working with events.
3. If changing an event or message shape, consider serialization compatibility and update affected producers and consumers in the same change. Call out unavoidable compatibility breaks.
4. Keep the package's CommonJS and declaration build configuration aligned with its exports. Do not redirect package exports to source files.
5. Verify with `pnpm --filter @repo/contracts build` and `pnpm --filter @repo/contracts check-types`. Type-check affected workspace consumers when their contract usage changed.

Do not add runtime dependencies to this types-focused package unless the requested contract genuinely needs runtime behavior.
