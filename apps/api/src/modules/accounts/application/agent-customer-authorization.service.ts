import { Role } from '../../../common/auth/roles.enum.js';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  ForbiddenDomainError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import type { AuditPort } from '../../audit/index.js';
import type {
  AgentCustomerAuthorizationPort,
  AgentCustomerAuthorizationRepositoryPort,
  AuthorizedAgentPaymentParties,
} from './agent-customer-authorization.port.js';

/**
 * Verifies that an authenticated agent is active in PostgreSQL and is
 * actively pre-associated with the target customer (#58).
 *
 * Unknown, non-customer, and unassociated customer IDs share one safe 404
 * response with zero PII so callers cannot probe customer existence.
 */
export class AgentCustomerAuthorizationService
  implements AgentCustomerAuthorizationPort
{
  constructor(
    private readonly repository: AgentCustomerAuthorizationRepositoryPort,
    private readonly audit?: AuditPort,
  ) {}

  async authorizeAgentPayment(
    rawAgentId: string,
    rawCustomerId: string,
  ): Promise<AuthorizedAgentPaymentParties> {
    const agentId = rawAgentId.trim();
    const customerId = rawCustomerId.trim();

    if (!customerId) {
      throw new DomainValidationError(
        'Customer id is required.',
        'CUSTOMER_ID_REQUIRED',
      );
    }

    const agent = await this.repository.findAccountById(agentId);
    if (!agent) {
      await this.recordDeniedAudit(agentId || null, customerId || 'unknown', 'AGENT_ACCOUNT_NOT_FOUND');
      throw new UnauthorizedDomainError(
        'Authenticated agent account was not found.',
        'AGENT_ACCOUNT_NOT_FOUND',
      );
    }

    if (agent.role !== Role.Agent) {
      await this.recordDeniedAudit(agent.id, customerId, 'AGENT_ROLE_REQUIRED');
      throw new ForbiddenDomainError(
        'Only agent accounts can initiate agent payments.',
        'AGENT_ROLE_REQUIRED',
      );
    }

    if (agent.status !== 'active') {
      await this.recordDeniedAudit(agent.id, customerId, 'ACCOUNT_BLOCKED');
      throw new ForbiddenDomainError(
        'This account is blocked.',
        'ACCOUNT_BLOCKED',
      );
    }

    const association = await this.repository.findActiveAssociation(
      agent.id,
      customerId,
    );
    if (!association || association.customerRole !== Role.Customer) {
      await this.recordDeniedAudit(
        agent.id,
        customerId,
        'AGENT_CUSTOMER_NOT_ASSOCIATED',
      );
      throw new EntityNotFoundError(
        'Customer not found or not associated with this agent.',
        'AGENT_CUSTOMER_NOT_FOUND',
      );
    }

    if (association.customerStatus !== 'active') {
      await this.recordDeniedAudit(
        agent.id,
        customerId,
        'CUSTOMER_ACCOUNT_INACTIVE',
      );
      throw new ConflictDomainError(
        'The customer account is not active.',
        'CUSTOMER_ACCOUNT_INACTIVE',
      );
    }

    return {
      agentId: agent.id,
      agentVerificationLevel: agent.verificationLevel,
      customerId,
    };
  }

  private async recordDeniedAudit(
    actorId: string | null,
    customerId: string,
    reason: string,
  ): Promise<void> {
    if (!this.audit) {
      return;
    }

    try {
      await this.audit.record({
        action: 'payment.agent_authorization.denied',
        entityType: 'account',
        entityId: customerId,
        actorId,
        actorType: actorId ? 'USER' : 'SYSTEM',
        reason,
        details: {
          outcome: 'DENIED',
          reason,
        },
      });
    } catch (error) {
      if (error instanceof DomainValidationError) {
        throw error;
      }
    }
  }
}
