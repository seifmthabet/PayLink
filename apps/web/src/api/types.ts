import type { components } from './schema'

export type Schemas = components['schemas']
export type User = Schemas['User']
export type UserRole = NonNullable<User['role']>
export type Wallet = Schemas['Wallet']
export type WalletTransaction = Schemas['WalletTransaction']
export type TopUp = Schemas['TopUp']
export type Biller = Schemas['Biller']
export type BillerDetails = Schemas['BillerDetails']
export type Payment = Schemas['Payment']
export type PaymentDetail = Schemas['PaymentDetail']
