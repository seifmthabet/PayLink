import type { Role } from '../../../common/auth/roles.enum.js';
import type { AccountStatus } from '../domain/account-status.js';
import type { VerificationLevel } from '../domain/verification-level.js';

export const AGENT_CUSTOMER_AUTHORIZATION_PORT = Symbol(
  'AGENT_CUSTOMER_AUTHORIZATION_PORT',
);
export const AGENT_CUSTOMER_AUTHORIZATION_REPOSITORY_PORT = Symbol(
  'AGENT_CUSTOMER_AUTHORIZATION_REPOSITORY_PORT',
);

export interface AuthorizedAgentPaymentParties {
  readonly agentId: string;
  readonly agentVerificationLevel: VerificationLevel;
  readonly customerId: string;
}

export interface AgentCustomerAuthorizationPort {
  authorizeAgentPayment(
    agentId: string,
    customerId: string,
  ): Promise<AuthorizedAgentPaymentParties>;
}

export interface AgentCustomerAccountRecord {
  readonly id: string;
  readonly role: Role;
  readonly status: AccountStatus;
  readonly verificationLevel: VerificationLevel;
}

export interface ActiveAgentCustomerAssociation {
  readonly customerRole: Role;
  readonly customerStatus: AccountStatus;
}

export interface AgentCustomerAuthorizationRepositoryPort {
  findAccountById(accountId: string): Promise<AgentCustomerAccountRecord | null>;
  findActiveAssociation(
    agentId: string,
    customerId: string,
  ): Promise<ActiveAgentCustomerAssociation | null>;
}
