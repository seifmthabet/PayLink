import type { components } from './schema'

export type Schemas = components['schemas']
export type User = Schemas['User']
export type UserRole = NonNullable<User['role']>
export type Wallet = Schemas['Wallet']
export type WalletTransaction = Schemas['WalletTransaction']
export type TopUp = Schemas['TopUp']
export type Biller = Schemas['Biller']
export type BillerDetails = Schemas['BillerDetails']
export type BillerService = NonNullable<BillerDetails['services']>[number]
export type InputField = NonNullable<BillerService['inputFields']>[number]
export type InquiryRequest = Schemas['InquiryRequest']
export type InquiryResponse = Schemas['InquiryResponse']
export type Payment = Schemas['Payment']
export type PaymentDetail = Schemas['PaymentDetail']
export type FeeRule = Schemas['FeeRule']
export type DailyReport = Schemas['DailyReport']
export type BillerUpdateRequest = Schemas['BillerUpdateRequest']
