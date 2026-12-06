# 0010. Registration and login with the auth library

- Status: Accepted
- Date: 2026-12-06

## Context

#33 needs a real customer journey: register, receive a token, log in again, and access authenticated routes. The repository currently has JWT verification (`JwtAuthProvider`) but no registration, login, password storage or token issuance.

`@nestjs/authentication` is already installed and wired in `AppModule`. It provides `PasswordHasher` (scrypt), `TokenService`, `@Public()`, `@CurrentUser()` and the authentication guard. The app config sets `refreshToken: false`.

## Decision

### 1. Use the first-party auth library, not custom auth

- `PasswordHasher` hashes and verifies passwords.
- `TokenService.issue(userId, { claims })` signs the access token.
- `JwtAuthProvider` verifies it on protected routes.
- `@Public()` opens register/login; `@CurrentUser()` supplies the principal elsewhere.

### 2. Store a scrypt hash, never a password

`accounts.account.password_hash` stores the library’s scrypt string. Registration hashes the password before the transaction. Login verifies it; for an unknown identifier, the library’s dummy-hash path is used so response timing does not reveal whether the account exists.

### 3. Registration creates the account, wallet and audit row atomically

The accounts module owns the transaction. It inserts the account, calls the wallet provisioning port with the same transaction, and writes the audit row. The token is issued only after the commit.

Duplicate identifiers and phones rely on unique indexes, not pre-checks:

- `accounts_identifier_uq` → 409 `ACCOUNT_IDENTIFIER_TAKEN`;
- `accounts_phone_uq` → 409 `ACCOUNT_PHONE_TAKEN`.

### 4. Login checks credentials and status

Login loads the account by identifier, verifies the hash, rejects a blocked account with 403 `ACCOUNT_BLOCKED`, and issues a token. Wrong credentials and unknown identifiers both return 401 `INVALID_CREDENTIALS`.

### 5. `GET /v1/auth/me` proves the token path

`GET /v1/auth/me` uses `@CurrentUser()`, loads the live account and returns the account plus its limits. It gives the frontend a session check and gives the tests a protected route that is not admin-only.

### 6. Tokens carry the minimum claims

`TokenService.issue` signs:

```text
sub    = account.id
role   = account.role
email  = account.email (when present)
name   = account.name (when present)
```

`JwtAuthProvider.validate` already maps these claims to `AuthenticatedUser`.

### 7. Refresh tokens and logout are out of scope

The app config disables refresh tokens. Logout is client-side token disposal. If the product later needs refresh-token families, logout revocation or session storage, enable them explicitly in the authentication module and add an ADR; do not invent a parallel auth stack.

## Consequences

- The full register → login → authenticated request journey works with the library already in the project.
- Password hashing and token signing stay out of the domain and application layers through ports/adapters.
- Login is constant-time with respect to unknown identifiers.
- A blocked account cannot log in, but an already-issued token remains valid until expiry; #44/#17 can add a live-status resolver if required.
- Refresh tokens, logout revocation and multi-device sessions are deferred.
- Test suites must use unique identifiers/phones and may lower the scrypt cost in test configuration.

## Alternatives considered

- **Custom bcrypt/JWT implementation** — rejected: duplicates the installed library and adds security surface.
- **Registration returns only the user, no token** — rejected: the documented `AuthResponse` and the walking skeleton need a token.
- **Defer login entirely** — rejected by the approved sequence; login is the second half of the journey.
- **Enable refresh tokens now** — rejected: not required for #33 and adds storage/session scope.
