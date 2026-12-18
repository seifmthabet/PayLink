import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PasswordHasher } from '@nestjs/authentication';
import { Pool, type PoolClient } from 'pg';

/**
 * Development-only demo seed. Every row has a deterministic id/natural key
 * and every insert is idempotent, so rerunning the seed neither duplicates
 * data nor modifies existing demo rows. It never deletes or resets anything.
 */

const PASSWORD = 'password123';

const ACCOUNTS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    role: 'customer',
    name: 'Mona Hassan',
    email: 'customer@example.com',
    phone: '+201012345678',
    identifier: 'CUST-1001',
    verificationLevel: 'basic',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    role: 'agent',
    name: 'Omar Fathy',
    email: 'agent@example.com',
    phone: '+201098765432',
    identifier: 'AGENT-2001',
    verificationLevel: 'verified',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    role: 'support',
    name: 'Salma Nabil',
    email: 'support@example.com',
    phone: '+201055555555',
    identifier: 'SUPPORT-3001',
    verificationLevel: 'verified',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    role: 'admin',
    name: 'Karim Adel',
    email: 'admin@example.com',
    phone: '+201066666666',
    identifier: 'ADMIN-4001',
    verificationLevel: 'verified',
  },
] as const;

const CUSTOMER_ID = ACCOUNTS[0].id;
const AGENT_ID = ACCOUNTS[1].id;

const WALLETS = [
  {
    id: '11111111-aaaa-4aaa-8aaa-111111111111',
    accountId: CUSTOMER_ID,
    walletType: 'CUSTOMER',
  },
  {
    id: '22222222-aaaa-4aaa-8aaa-222222222222',
    accountId: AGENT_ID,
    walletType: 'AGENT',
  },
] as const;

const CLEARING_WALLET_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const BILLERS = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    code: 'ELECTROCO',
    name: 'ElectroCo',
    description: 'Prepaid and postpaid electricity bills.',
    protocol: 'REST_JSON',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    code: 'AQUACO',
    name: 'AquaCo',
    description: 'Water and wastewater bills.',
    protocol: 'SOAP_XML',
  },
  {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    code: 'TOPUPNET',
    name: 'TopUpNet',
    description: 'Mobile airtime top-ups.',
    protocol: 'REST_JSON',
  },
  {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    code: 'NETCO',
    name: 'NetCo',
    description: 'Home internet bills paid through daily batches.',
    protocol: 'BATCH_CSV',
  },
] as const;

const SERVICES = [
  {
    id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
    billerId: BILLERS[0].id,
    code: 'prepaid',
    name: 'Prepaid meter',
    category: 'ELECTRICITY',
    amountMode: 'fixed',
    minAmount: '20.00',
    maxAmount: '5000.00',
    fields: [
      {
        id: 'aaaaaaaa-1111-4222-8222-aaaaaaaaaaaa',
        name: 'meterNumber',
        label: 'Meter number',
        type: 'string',
        validationRegex: '^\\d{8}$',
        minLength: 8,
        maxLength: 8,
        isRequired: true,
      },
    ],
  },
  {
    id: 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa',
    billerId: BILLERS[0].id,
    code: 'postpaid',
    name: 'Postpaid account',
    category: 'ELECTRICITY',
    amountMode: 'fixed',
    minAmount: '50.00',
    maxAmount: '20000.00',
    fields: [
      {
        id: 'aaaaaaaa-2222-4333-8333-aaaaaaaaaaaa',
        name: 'meterNumber',
        label: 'Meter number',
        type: 'string',
        validationRegex: '^\\d{8}$',
        minLength: 8,
        maxLength: 8,
        isRequired: true,
      },
    ],
  },
  {
    id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb',
    billerId: BILLERS[1].id,
    code: 'water',
    name: 'Water account',
    category: 'WATER',
    amountMode: 'fixed',
    minAmount: '20.00',
    maxAmount: '10000.00',
    fields: [
      {
        id: 'bbbbbbbb-1111-4222-8222-bbbbbbbbbbbb',
        name: 'accountNumber',
        label: 'Water account number',
        type: 'string',
        validationRegex: '^WA-\\d{6}$',
        minLength: 9,
        maxLength: 9,
        isRequired: true,
      },
    ],
  },
  {
    id: 'cccccccc-1111-4111-8111-cccccccccccc',
    billerId: BILLERS[2].id,
    code: 'airtime',
    name: 'Mobile top-up',
    category: 'MOBILE',
    amountMode: 'open',
    minAmount: '10.00',
    maxAmount: '20000.00',
    fields: [
      {
        id: 'cccccccc-1111-4222-8222-cccccccccccc',
        name: 'msisdn',
        label: 'Mobile number',
        type: 'string',
        validationRegex: '^01[0125]\\d{8}$',
        minLength: 11,
        maxLength: 11,
        isRequired: true,
      },
    ],
  },
  {
    id: 'dddddddd-1111-4111-8111-dddddddddddd',
    billerId: BILLERS[3].id,
    code: 'internet',
    name: 'Home internet',
    category: 'INTERNET',
    amountMode: 'open',
    minAmount: '50.00',
    maxAmount: '20000.00',
    fields: [
      {
        id: 'dddddddd-1111-4222-8222-dddddddddddd',
        name: 'account',
        label: 'NetCo account',
        type: 'string',
        validationRegex: '^NC-\\d{4}$',
        minLength: 7,
        maxLength: 7,
        isRequired: true,
      },
    ],
  },
] as const;

async function seedAccounts(client: PoolClient): Promise<void> {
  const hasher = new PasswordHasher({ logN: 10 });
  const passwordHash = await hasher.hash(PASSWORD);

  for (const account of ACCOUNTS) {
    await client.query(
      `INSERT INTO accounts.account
         (id, role, name, email, phone, identifier, password_hash, status, verification_level)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        account.id,
        account.role,
        account.name,
        account.email,
        account.phone,
        account.identifier,
        passwordHash,
        account.verificationLevel,
      ],
    );

    if (account.role === 'customer' || account.role === 'agent') {
      const wallet = WALLETS.find((entry) => entry.accountId === account.id);
      if (wallet) {
        await client.query(
          `INSERT INTO wallet.wallets (id, account_id, system_key, wallet_type, currency)
           VALUES ($1, $2, NULL, $3, 'EGP')
           ON CONFLICT (id) DO NOTHING`,
          [wallet.id, wallet.accountId, wallet.walletType],
        );
      }
    }
  }

  await client.query(
    `INSERT INTO accounts.agent_customer_associations (id, agent_id, customer_id, status)
     VALUES ($1, $2, $3, 'active')
     ON CONFLICT (agent_id, customer_id) DO NOTHING`,
    ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', AGENT_ID, CUSTOMER_ID],
  );
}

async function seedWallets(client: PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO wallet.wallets (id, account_id, system_key, wallet_type, currency)
     VALUES ($1, NULL, 'card-in:clearing', 'BILLER_CLEARING', 'EGP')
     ON CONFLICT DO NOTHING`,
    [CLEARING_WALLET_ID],
  );

  const clearing = await client.query<{ id: string }>(
    `SELECT id FROM wallet.wallets WHERE system_key = 'card-in:clearing'`,
  );
  const clearingId = clearing.rows[0]?.id;
  if (!clearingId) throw new Error('Demo clearing wallet could not be created.');
  if (clearingId !== CLEARING_WALLET_ID) {
    // Another clearing wallet already owns the key; use it for the seed entries.
    await seedTopUpWithClearing(client, clearingId);
    return;
  }
  await seedTopUpWithClearing(client, CLEARING_WALLET_ID);
}

async function seedTopUpWithClearing(
  client: PoolClient,
  clearingId: string,
): Promise<void> {
  const balances = [
    {
      reference: `demo:seed:card-topup:${CUSTOMER_ID}`,
      transactionId: 'f1111111-1111-4111-8111-111111111111',
      walletId: WALLETS[0].id,
      amount: '5000.00',
      description: 'Demo card wallet top-up',
      debitEntryId: 'f1111111-2222-4222-8222-111111111111',
      creditEntryId: 'f1111111-3333-4333-8333-111111111111',
    },
    {
      reference: `demo:seed:card-topup:${AGENT_ID}`,
      transactionId: 'f2222222-1111-4111-8111-222222222222',
      walletId: WALLETS[1].id,
      amount: '5000.00',
      description: 'Demo card wallet top-up',
      debitEntryId: 'f2222222-2222-4222-8222-222222222222',
      creditEntryId: 'f2222222-3333-4333-8333-222222222222',
    },
  ];

  for (const entry of balances) {
    const exists = await client.query(
      `SELECT 1 FROM wallet.ledger_transactions WHERE reference = $1`,
      [entry.reference],
    );
    if (exists.rowCount && exists.rowCount > 0) continue;

    await client.query(
      `INSERT INTO wallet.ledger_transactions (id, reference, description)
       VALUES ($1, $2, $3)`,
      [entry.transactionId, entry.reference, entry.description],
    );
    await client.query(
      `INSERT INTO wallet.ledger_entries
         (id, ledger_transaction_id, wallet_id, amount, bucket, entry_type)
       VALUES
         ($1, $3, $4, $5::numeric * -1, 'AVAILABLE', 'TOPUP'),
         ($2, $3, $6, $5::numeric, 'AVAILABLE', 'TOPUP')`,
      [
        entry.debitEntryId,
        entry.creditEntryId,
        entry.transactionId,
        clearingId,
        entry.amount,
        entry.walletId,
      ],
    );
  }
}

async function seedCatalog(client: PoolClient): Promise<void> {
  for (const biller of BILLERS) {
    await client.query(
      `INSERT INTO catalog.billers (id, code, name, description, protocol, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (id) DO NOTHING`,
      [
        biller.id,
        biller.code,
        biller.name,
        biller.description,
        biller.protocol,
      ],
    );
  }

  for (const service of SERVICES) {
    await client.query(
      `INSERT INTO catalog.biller_services
         (id, biller_id, code, name, category, amount_mode, min_amount, max_amount, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
       ON CONFLICT (id) DO NOTHING`,
      [
        service.id,
        service.billerId,
        service.code,
        service.name,
        service.category,
        service.amountMode,
        service.minAmount,
        service.maxAmount,
      ],
    );

    for (const field of service.fields) {
      await client.query(
        `INSERT INTO catalog.input_fields
           (id, service_id, name, label, type, validation_regex, min_length, max_length, is_required)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          field.id,
          service.id,
          field.name,
          field.label,
          field.type,
          field.validationRegex,
          field.minLength,
          field.maxLength,
          field.isRequired,
        ],
      );
    }
  }
}

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) return;

  for (const envPath of [
    resolve(import.meta.dirname, '../../.env'),
    resolve(import.meta.dirname, '../../../../.env'),
  ]) {
    if (existsSync(envPath)) {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

export async function runSeed(): Promise<void> {
  loadEnvIfNeeded();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run the demo seed.');
  }

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await seedAccounts(client);
    await seedCatalog(client);
    await seedWallets(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (import.meta.main) {
  await runSeed();
  console.log('Demo seed complete.');
}
