import type { IssuedAccessToken } from './token-issuer.port.js';
import type { AccountView } from './account.view.js';

/** The body register and login return: an access token plus the account. */
export interface AuthResult extends IssuedAccessToken {
  readonly tokenType: 'Bearer';
  readonly user: AccountView;
}
