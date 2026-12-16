import type { components } from './schema'

export type Schemas = components['schemas']

// Common & errors
export type ApiErrorBody = Schemas['Error']
export type ApiValidationError = Schemas['ValidationError']
export type ApiPaymentError = Schemas['PaymentError']
export type ErrorCode = Schemas['ErrorCode']
export type PaymentRejectionCode = Schemas['PaymentRejectionCode']
export type PaymentFailureCode = Schemas['PaymentFailureCode']
export type Money = Schemas['Money']
export type Percentage = Schemas['Percentage']
export type PaginationMeta = Schemas['Pagination']

// Auth & users
export type User = Schemas['User']
export type UserRole = NonNullable<User['role']>
export type UserPage = Schemas['UserPage']
export type CustomerLookup = Schemas['CustomerLookup']
export type AdminUserCreateRequest = Schemas['AdminUserCreateRequest']

// Wallet
export type Wallet = Schemas['Wallet']
export type WalletTransaction = Schemas['WalletTransaction']
export type WalletTransactionPage = Schemas['WalletTransactionPage']
export type TopUpRequest = Schemas['TopUpRequest']
export type TopUp = Schemas['TopUp']

// Catalog
export type Biller = Schemas['Biller']
export type BillerDetails = Schemas['BillerDetails']
export type AdminBillerPage = Schemas['AdminBillerPage']
export type BillerService = NonNullable<BillerDetails['services']>[number]
export type AmountMode = Schemas['AmountMode']
export type InputField = NonNullable<BillerService['inputFields']>[number]
export type BillerCreateRequest = Schemas['BillerCreateRequest']
export type BillerUpdateRequest = Schemas['BillerUpdateRequest']
export type ServiceCreateRequest = Schemas['ServiceCreateRequest']
export type ServiceUpdateRequest = Schemas['ServiceUpdateRequest']

// Payments & refunds
export type PaymentStatus = Schemas['PaymentStatus']
export type InquiryRequest = Schemas['InquiryRequest']
export type InquiryResponse = Schemas['InquiryResponse']
export type PaymentRequest = Schemas['PaymentRequest']
export type Payment = Schemas['Payment']
export type PaymentPage = Schemas['PaymentPage']
export type PaymentDetail = Schemas['PaymentDetail']
export type SupportPaymentDetail = Schemas['SupportPaymentDetail']
export type RefundRequest = Schemas['RefundRequest']
export type RefundRequestPage = Schemas['RefundRequestPage']

// Notifications
export type Notification = Schemas['Notification']
export type NotificationPage = Schemas['NotificationPage']

// Admin & support operations
export type FeeRule = Schemas['FeeRule']
export type Promotion = Schemas['Promotion']
export type PromotionPage = Schemas['PromotionPage']
export type PromotionUpdateRequest = Schemas['PromotionUpdateRequest']
export type Setting = Schemas['Setting']
export type SettingList = Schemas['SettingList']
export type ReconciliationJob = Schemas['ReconciliationJob']
export type ReconciliationJobPage = Schemas['ReconciliationJobPage']
export type ReconciliationItem = Schemas['ReconciliationItem']
export type ReconciliationItemPage = Schemas['ReconciliationItemPage']
export type AuditLog = Schemas['AuditLog']
export type AuditLogPage = Schemas['AuditLogPage']
export type DailyReport = Schemas['DailyReport']
