import { eq } from 'drizzle-orm';
import { Role } from '../../../common/auth/roles.enum.js';
import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import type { DatabaseExecutor } from '../../../database/index.js';
import type {
  Account,
  AccountStatus,
  VerificationLevel,
} from '../domain/index.js';
import type { AccountRepositoryPort } from '../application/account.repository.port.js';
import { accounts } from './accounts.schema.js';

type AccountRow = typeof accounts.$inferSelect;

function toDomain(row: AccountRow): Account {
  return {
    id: row.id,
    role: row.role as Role,
    name: row.name,
    email: row.email,
    phone: row.phone,
    identifier: row.identifier,
    passwordHash: row.passwordHash,
    status: row.status as AccountStatus,
    verificationLevel: row.verificationLevel as VerificationLevel,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Maps the partial unique indexes to the API error codes the plan defines.
 * The index name is the PostgreSQL `constraint` field for a unique violation.
 */
function toDomainError(error: unknown): unknown {
  let current: unknown = error;

  for (
    let depth = 0;
    depth < 5 && typeof current === 'object' && current !== null;
    depth++
  ) {
    const { code, constraint, cause } = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };

    if (code === '23505') {
      if (constraint === 'accounts_identifier_uq') {
        return new ConflictDomainError(
          'An account with this identifier already exists.',
          'ACCOUNT_IDENTIFIER_TAKEN',
        );
      }

      if (constraint === 'accounts_phone_uq') {
        return new ConflictDomainError(
          'An account with this phone number already exists.',
          'ACCOUNT_PHONE_TAKEN',
        );
      }

      return new ConflictDomainError(
        'An account with these details already exists.',
        'ACCOUNT_ALREADY_EXISTS',
      );
    }

    current = cause;
  }

  return error;
}

/**
 * `accounts.account` adapter. It accepts the pool or a transaction executor,
 * so the same class serves reads and the registration/verification units of
 * work.
 */
export class DrizzleAccountRepository implements AccountRepositoryPort {
  constructor(private readonly db: DatabaseExecutor) {}

  async insert(account: Account): Promise<void> {
    try {
      await this.db.insert(accounts).values({
        id: account.id,
        role: account.role,
        name: account.name,
        email: account.email,
        phone: account.phone,
        identifier: account.identifier,
        passwordHash: account.passwordHash,
        status: account.status,
        verificationLevel: account.verificationLevel,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      });
    } catch (error) {
      throw toDomainError(error);
    }
  }

  async findById(id: string): Promise<Account | null> {
    const [row] = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.id, id));

    return row ? toDomain(row) : null;
  }

  async findByIdentifier(identifier: string): Promise<Account | null> {
    const [row] = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.identifier, identifier));

    return row ? toDomain(row) : null;
  }

  async findByIdForUpdate(id: string): Promise<Account | null> {
    const [row] = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.id, id))
      .for('update');

    return row ? toDomain(row) : null;
  }

  async updateVerificationLevel(
    id: string,
    level: VerificationLevel,
  ): Promise<Account> {
    const [row] = await this.db
      .update(accounts)
      .set({ verificationLevel: level, updatedAt: new Date() })
      .where(eq(accounts.id, id))
      .returning();

    if (!row) {
      throw new Error(`Account ${id} disappeared during verification update.`);
    }

    return toDomain(row);
  }

  async updateStatus(
    id: string,
    status: AccountStatus,
  ): Promise<Account> {
    const [row] = await this.db
      .update(accounts)
      .set({ status, updatedAt: new Date() })
      .where(eq(accounts.id, id))
      .returning();

    if (!row) {
      throw new Error(`Account ${id} disappeared during status update.`);
    }
    return toDomain(row);
  }
}
