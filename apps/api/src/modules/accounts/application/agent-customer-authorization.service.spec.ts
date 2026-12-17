import { describe, expect, it, vi } from 'vitest';

import { Role } from '../../../common/auth/roles.enum.js';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  ForbiddenDomainError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import type { AuditPort } from '../../audit/index.js';
import type { AgentCustomerAuthorizationRepositoryPort } from './agent-customer-authorization.port.js';
import { AgentCustomerAuthorizationService } from './agent-customer-authorization.service.js';

function createHarness(overrides?: {
  account?: Awaited<
    ReturnType<AgentCustomerAuthorizationRepositoryPort['findAccountById']>
  >;
  association?: Awaited<
    ReturnType<
      AgentCustomerAuthorizationRepositoryPort['findActiveAssociation']
    >
  >;
}) {
  const repository: AgentCustomerAuthorizationRepositoryPort = {
    findAccountById: vi.fn().mockResolvedValue(
      overrides && 'account' in overrides
        ? overrides.account
        : {
            id: 'agent-1',
            role: Role.Agent,
            status: 'active',
            verificationLevel: 'verified',
          },
    ),
    findActiveAssociation: vi.fn().mockResolvedValue(
      overrides && 'association' in overrides
        ? overrides.association
        : {
            customerRole: Role.Customer,
            customerStatus: 'active',
          },
    ),
  };

  const audit: AuditPort = {
    record: vi.fn().mockResolvedValue(undefined),
  };

  return {
    service: new AgentCustomerAuthorizationService(repository, audit),
    repository,
    audit,
  };
}

describe('AgentCustomerAuthorizationService', () => {
  it('authorizes an active agent paying for an active pre-associated customer', async () => {
    const { service, repository, audit } = createHarness();

    const result = await service.authorizeAgentPayment('agent-1', 'cust-1');

    expect(result).toEqual({
      agentId: 'agent-1',
      agentVerificationLevel: 'verified',
      customerId: 'cust-1',
    });
    expect(repository.findActiveAssociation).toHaveBeenCalledWith(
      'agent-1',
      'cust-1',
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a blank customer id before querying', async () => {
    const { service, repository } = createHarness();

    await expect(
      service.authorizeAgentPayment('agent-1', '   '),
    ).rejects.toThrow(DomainValidationError);
    expect(repository.findAccountById).not.toHaveBeenCalled();
  });

  it('rejects a missing authenticated agent account with 401 and audit', async () => {
    const { service, audit } = createHarness({ account: null });

    await expect(
      service.authorizeAgentPayment('agent-1', 'cust-1'),
    ).rejects.toThrow(UnauthorizedDomainError);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.agent_authorization.denied',
        reason: 'AGENT_ACCOUNT_NOT_FOUND',
      }),
    );
  });

  it('rejects a non-agent account even if JWT claims were stale', async () => {
    const { service } = createHarness({
      account: {
        id: 'agent-1',
        role: Role.Customer,
        status: 'active',
        verificationLevel: 'basic',
      },
    });

    await expect(
      service.authorizeAgentPayment('agent-1', 'cust-1'),
    ).rejects.toMatchObject({
      code: 'AGENT_ROLE_REQUIRED',
      kind: 'FORBIDDEN',
    });
  });

  it('rejects a blocked agent account with 403', async () => {
    const { service } = createHarness({
      account: {
        id: 'agent-1',
        role: Role.Agent,
        status: 'blocked',
        verificationLevel: 'basic',
      },
    });

    await expect(
      service.authorizeAgentPayment('agent-1', 'cust-1'),
    ).rejects.toThrow(ForbiddenDomainError);
  });

  it('returns identical safe 404 for unknown, unassociated, and non-customer targets without PII', async () => {
    const unassociated = createHarness({ association: null });
    const nonCustomer = createHarness({
      association: { customerRole: Role.Agent, customerStatus: 'active' },
    });

    const err1 = await unassociated.service
      .authorizeAgentPayment('agent-1', 'cust-missing')
      .catch((e: unknown) => e);
    const err2 = await nonCustomer.service
      .authorizeAgentPayment('agent-1', 'agent-2')
      .catch((e: unknown) => e);

    expect(err1).toBeInstanceOf(EntityNotFoundError);
    expect(err2).toBeInstanceOf(EntityNotFoundError);
    expect((err1 as EntityNotFoundError).code).toBe('AGENT_CUSTOMER_NOT_FOUND');
    expect((err2 as EntityNotFoundError).code).toBe('AGENT_CUSTOMER_NOT_FOUND');
    expect((err1 as EntityNotFoundError).message).toBe(
      (err2 as EntityNotFoundError).message,
    );
    expect((err1 as EntityNotFoundError).details).toBeUndefined();
    expect(unassociated.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.agent_authorization.denied',
        entityId: 'cust-missing',
        actorId: 'agent-1',
        reason: 'AGENT_CUSTOMER_NOT_ASSOCIATED',
      }),
    );
  });

  it('rejects an inactive associated customer with 409 and no PII', async () => {
    const { service, audit } = createHarness({
      association: { customerRole: Role.Customer, customerStatus: 'blocked' },
    });

    const err = await service
      .authorizeAgentPayment('agent-1', 'cust-1')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ConflictDomainError);
    expect((err as ConflictDomainError).code).toBe('CUSTOMER_ACCOUNT_INACTIVE');
    expect((err as ConflictDomainError).details).toBeUndefined();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.agent_authorization.denied',
        reason: 'CUSTOMER_ACCOUNT_INACTIVE',
      }),
    );
  });
});
