import type {
  BillerDetails,
  Payment,
  TopUp,
  User,
  Wallet,
  WalletTransaction,
} from '../api/types'
import { createSeed } from './seed'

export interface MockAccount {
  identifier: string
  password: string
  user: User
}

export interface MockTopUp {
  ownerId: string
  amount: string
  method: 'card' | 'agent_cash'
  topUp: TopUp
}

export interface MockSeed {
  accounts: MockAccount[]
  wallets: Array<{ ownerId: string; wallet: Wallet }>
  transactions: Array<{ ownerId: string; entries: WalletTransaction[] }>
  payments: Payment[]
  billers: BillerDetails[]
}

export const db = {
  accounts: [] as MockAccount[],
  wallets: new Map<string, Wallet>(),
  transactions: new Map<string, WalletTransaction[]>(),
  topUps: new Map<string, MockTopUp>(),
  payments: [] as Payment[],
  billers: [] as BillerDetails[],
  tokens: new Map<string, string>(),
}

let tokenCounter = 0

export function resetMockDb(): void {
  const seed = createSeed()

  db.accounts.splice(0, db.accounts.length, ...seed.accounts)
  db.wallets.clear()
  for (const entry of seed.wallets) {
    db.wallets.set(entry.ownerId, entry.wallet)
  }
  db.transactions.clear()
  for (const entry of seed.transactions) {
    db.transactions.set(entry.ownerId, entry.entries)
  }
  db.topUps.clear()
  db.payments.splice(0, db.payments.length, ...seed.payments)
  db.billers.splice(0, db.billers.length, ...seed.billers)
  db.tokens.clear()
  tokenCounter = 0
}

resetMockDb()

export function issueToken(userId: string): string {
  tokenCounter += 1
  const token = `mock.${userId}.${tokenCounter}`
  db.tokens.set(token, userId)
  return token
}

export function accountForToken(token: string): MockAccount | null {
  const userId = db.tokens.get(token)
  if (!userId) return null
  return db.accounts.find((account) => account.user.id === userId) ?? null
}

export function accountForLogin(identifier: string): MockAccount | null {
  const needle = identifier.trim().toLowerCase()
  return (
    db.accounts.find(
      (account) =>
        account.identifier.toLowerCase() === needle ||
        account.user.email?.toLowerCase() === needle ||
        account.user.phone === identifier.trim(),
    ) ?? null
  )
}

export function walletFor(userId: string): Wallet | undefined {
  return db.wallets.get(userId)
}

export function findBiller(code: string): BillerDetails | undefined {
  return db.billers.find(
    (biller) => biller.code?.toLowerCase() === code.toLowerCase(),
  )
}
