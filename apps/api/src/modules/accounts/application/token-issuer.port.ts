import type { Account } from '../domain/index.js';

export const TOKEN_ISSUER_PORT = Symbol('TOKEN_ISSUER_PORT');

export interface IssuedAccessToken {
  readonly accessToken: string;
  readonly expiresIn: number;
}

export interface TokenIssuerPort {
  issue(account: Account): Promise<IssuedAccessToken>;
}
