import type { Db } from './db/connection.js';

interface SeedBill {
  biller: string;
  accountRef: string;
  customerName: string;
  amount: number;
  dueDate: string | null;
  status?: 'OPEN' | 'PAID' | 'SUSPENDED';
}

const SEED_BILLS: readonly SeedBill[] = [
  {
    biller: 'ELECTROCO',
    accountRef: '10000001',
    customerName: 'Sara Hassan',
    amount: 35000,
    dueDate: '2026-12-15',
  },
  {
    biller: 'ELECTROCO',
    accountRef: '10000002',
    customerName: 'Omar Adel',
    amount: 120050,
    dueDate: '2026-12-15',
  },
  {
    biller: 'ELECTROCO',
    accountRef: '10000003',
    customerName: 'Mona Khaled',
    amount: 0,
    dueDate: '2026-12-15',
    status: 'PAID',
  },
  {
    biller: 'ELECTROCO',
    accountRef: '10000004',
    customerName: 'Hany Samir',
    amount: 1_000_000,
    dueDate: '2026-12-15',
  },
  {
    biller: 'ELECTROCO',
    accountRef: '10000098',
    customerName: 'Test Slow',
    amount: 10000,
    dueDate: '2026-12-15',
  },
  {
    biller: 'ELECTROCO',
    accountRef: '10000099',
    customerName: 'Test Suspended',
    amount: 10000,
    dueDate: '2026-12-15',
    status: 'SUSPENDED',
  },
  {
    biller: 'AQUACO',
    accountRef: 'WA-100245',
    customerName: 'Aqua Customer 245',
    amount: 12050,
    dueDate: '2026-12-20',
  },
  {
    biller: 'AQUACO',
    accountRef: 'WA-100246',
    customerName: 'Aqua Customer 246',
    amount: 7500,
    dueDate: '2026-12-20',
  },
  {
    biller: 'AQUACO',
    accountRef: 'WA-100247',
    customerName: 'Aqua Customer 247',
    amount: 0,
    dueDate: '2026-12-20',
    status: 'PAID',
  },
  {
    biller: 'AQUACO',
    accountRef: 'WA-100250',
    customerName: 'Aqua Customer 250',
    amount: 6000,
    dueDate: '2026-12-20',
    status: 'SUSPENDED',
  },
  {
    biller: 'NETCO',
    accountRef: 'NC-5001',
    customerName: 'NetCo Account 5001',
    amount: 0,
    dueDate: null,
  },
  {
    biller: 'NETCO',
    accountRef: 'NC-5002',
    customerName: 'NetCo Account 5002',
    amount: 0,
    dueDate: null,
  },
];

export function seedBills(db: Db, biller?: string): void {
  const insert = db.prepare(
    `INSERT INTO bills (biller, account_ref, customer_name, amount_due_piasters, due_date, status)
     VALUES (@biller, @accountRef, @customerName, @amount, @dueDate, @status)`,
  );
  const seed = db.transaction(() => {
    for (const bill of SEED_BILLS.filter(
      (item) => biller === undefined || item.biller === biller,
    )) {
      insert.run({
        ...bill,
        status: bill.status ?? 'OPEN',
      });
    }
  });
  seed.immediate();
}

export function seedIfEmpty(db: Db, enabled: boolean): void {
  const count = db.prepare('SELECT COUNT(*) AS count FROM bills').get() as {
    count: number;
  };
  if (enabled && count.count === 0) seedBills(db);
}
