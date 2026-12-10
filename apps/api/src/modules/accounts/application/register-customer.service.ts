import { randomUUID } from 'node:crypto';
import { createCustomerAccount } from '../domain/index.js';
import type { AuthResult } from './auth-result.js';
import type { AccountTransactionPort } from './account-transaction.port.js';
import { toAccountView } from './account.view.js';
import type { PasswordHasherPort } from './password-hasher.port.js';
import type { TokenIssuerPort } from './token-issuer.port.js';

export interface RegisterCustomerInput {
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly identifier: string;
  readonly password: string;
}

/**
 * Registration unit of work (FR-1): one transaction creates the account, its
 * wallet and the audit row, then the token is issued after commit.
 */
export class RegisterCustomerService {
  constructor(
    private readonly transactions: AccountTransactionPort,
    private readonly passwordHasher: PasswordHasherPort,
    private readonly tokenIssuer: TokenIssuerPort,
  ) {}

  async register(input: RegisterCustomerInput): Promise<AuthResult> {
    const passwordHash = await this.passwordHasher.hash(input.password);
    const account = createCustomerAccount({
      id: randomUUID(),
      name: input.name,
      email: input.email,
      phone: input.phone,
      identifier: input.identifier,
      passwordHash,
    });

    await this.transactions.run(async ({ accounts, walletProvisioning, audit }) => {
      await accounts.insert(account);

      const wallet = await walletProvisioning.createWalletForAccount(
        account.id,
        undefined,
        {
          actorId: account.id,
          actorType: 'USER',
          correlationId: account.id,
        },
      );

      await audit.record({
        action: 'account.customer.registered',
        entityType: 'account',
        entityId: account.id,
        actorId: account.id,
        actorType: 'USER',
        correlationId: account.id,
        details: {
          walletId: wallet.id,
          verificationLevel: account.verificationLevel,
        },
      });
    });

    const token = await this.tokenIssuer.issue(account);

    return { ...token, tokenType: 'Bearer', user: toAccountView(account) };
  }
}
