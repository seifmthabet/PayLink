import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { Role } from '../../../common/auth/roles.enum.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/index.js';
import type {
  ActiveAgentCustomerAssociation,
  AgentCustomerAccountRecord,
  AgentCustomerAuthorizationRepositoryPort,
} from '../application/agent-customer-authorization.port.js';
import type { AccountStatus, VerificationLevel } from '../domain/index.js';
import { accounts, agentCustomerAssociations } from './accounts.schema.js';

@Injectable()
export class DrizzleAgentCustomerAuthorizationRepository
  implements AgentCustomerAuthorizationRepositoryPort
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
  ) {}

  async findAccountById(
    accountId: string,
  ): Promise<AgentCustomerAccountRecord | null> {
    const [row] = await this.db
      .select({
        id: accounts.id,
        role: accounts.role,
        status: accounts.status,
        verificationLevel: accounts.verificationLevel,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);

    return row
      ? {
          id: row.id,
          role: row.role as Role,
          status: row.status as AccountStatus,
          verificationLevel: row.verificationLevel as VerificationLevel,
        }
      : null;
  }

  async findActiveAssociation(
    agentId: string,
    customerId: string,
  ): Promise<ActiveAgentCustomerAssociation | null> {
    const [row] = await this.db
      .select({
        customerRole: accounts.role,
        customerStatus: accounts.status,
      })
      .from(agentCustomerAssociations)
      .innerJoin(
        accounts,
        eq(agentCustomerAssociations.customerId, accounts.id),
      )
      .where(
        and(
          eq(agentCustomerAssociations.agentId, agentId),
          eq(agentCustomerAssociations.customerId, customerId),
          eq(agentCustomerAssociations.status, 'active'),
        ),
      )
      .limit(1);

    return row
      ? {
          customerRole: row.customerRole as Role,
          customerStatus: row.customerStatus as AccountStatus,
        }
      : null;
  }
}
