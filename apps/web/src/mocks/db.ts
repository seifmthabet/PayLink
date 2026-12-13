import type {
  BillerDetails,
  FeeRule,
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

export interface MockInquiry {
  inquiryId: string
  billerCode: string
  serviceCode: string
  customerInputs: Record<string, string>
  billAmount: string
  serviceFee: string
  totalAmount: string
  billerReference: string
  expiresAt: string
}

export interface MockPaymentReplay {
  requestHash: string
  status: number
  body: unknown
}

export interface MockSeed {
  accounts: MockAccount[]
  wallets: Array<{ ownerId: string; wallet: Wallet }>
  transactions: Array<{ ownerId: string; entries: WalletTransaction[] }>
  payments: Payment[]
  billers: BillerDetails[]
  feeRules: FeeRule[]
}

export const db = {
  accounts: [] as MockAccount[],
  wallets: new Map<string, Wallet>(),
  transactions: new Map<string, WalletTransaction[]>(),
  topUps: new Map<string, MockTopUp>(),
  payments: [] as Payment[],
  billers: [] as BillerDetails[],
  feeRules: [] as FeeRule[],
  inquiries: new Map<string, MockInquiry>(),
  paymentReplays: new Map<string, MockPaymentReplay>(),
  paymentBillerReferences: new Map<string, string>(),
  paymentTimers: [] as Array<ReturnType<typeof setTimeout>>,
  tokens: new Map<string, string>(),
}

let tokenCounter = 0
let paymentSequence = 0
let inquirySequence = 0

export function nextPaymentSequence(): number {
  paymentSequence += 1
  return paymentSequence
}

export function nextInquirySequence(): number {
  inquirySequence += 1
  return inquirySequence
}

export function resetMockDb(): void {
  const seed = createSeed()

  for (const timer of db.paymentTimers) {
    clearTimeout(timer)
  }
  db.paymentTimers.splice(0, db.paymentTimers.length)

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
  db.feeRules.splice(0, db.feeRules.length, ...seed.feeRules)
  db.inquiries.clear()
  db.paymentReplays.clear()
  db.paymentBillerReferences.clear()
  db.tokens.clear()
  tokenCounter = 0
  paymentSequence = 0
  inquirySequence = 0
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
