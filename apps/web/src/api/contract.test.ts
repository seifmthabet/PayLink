import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { components, operations, paths } from './schema'

const HTTP_METHODS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace',
] as const

type HttpMethod = (typeof HTTP_METHODS)[number]

interface OpenApiDocument {
  openapi: string
  info: { title: string; version: string }
  paths: Record<
    string,
    Partial<
      Record<
        HttpMethod,
        {
          operationId?: string
          'x-required-roles'?: string[]
        }
      >
    >
  >
  components: {
    schemas: Record<string, unknown>
  }
}

const EXPECTED_PATHS = [
  '/v1/auth/register',
  '/v1/auth/login',
  '/v1/auth/me',
  '/v1/wallet',
  '/v1/wallet/transactions',
  '/v1/wallet/top-ups',
  '/v1/admin/users/{id}/verification',
  '/v1/billers',
  '/v1/billers/{code}',
  '/v1/admin/billers',
  '/v1/admin/billers/{id}',
  '/v1/admin/billers/{id}/disable',
  '/v1/admin/billers/{id}/services',
  '/v1/admin/services/{id}',
  '/v1/payments/inquiries',
  '/v1/payments',
  '/v1/payments/{reference}',
  '/v1/agent/payments',
  '/v1/support/payments/{reference}',
  '/v1/payments/{reference}/refund-requests',
  '/v1/support/refund-requests/{id}/approve',
  '/v1/callbacks/topupnet',
  '/v1/admin/fee-rules',
  '/v1/admin/fee-rules/{id}',
  '/v1/admin/promotions',
  '/v1/admin/settings/{key}',
  '/v1/support/users/{id}/block',
  '/v1/support/users/{id}/unblock',
  '/v1/notifications',
  '/v1/admin/reconciliation/run',
  '/v1/support/reconciliation/items',
  '/v1/support/reconciliation/items/{id}',
  '/v1/admin/audit-log',
  '/v1/admin/reports/daily-totals',
  '/v1/agent/customers/lookup',
  '/v1/admin/users',
  '/v1/support/users',
  '/v1/support/payments',
  '/v1/refund-requests',
  '/v1/support/refund-requests',
  '/v1/support/refund-requests/{id}/reject',
  '/v1/admin/billers/{id}/enable',
  '/v1/admin/promotions/{id}',
  '/v1/admin/settings',
  '/v1/admin/reconciliation/jobs',
  '/v1/admin/reconciliation/jobs/{id}',
  '/health',
] as const

const EXPECTED_OPERATIONS: ReadonlyArray<
  readonly [string, string, keyof operations, readonly string[]]
> = [
  ['POST', '/v1/auth/register', 'registerCustomer', ['public']],
  ['POST', '/v1/auth/login', 'login', ['public']],
  ['GET', '/v1/auth/me', 'getCurrentAccount', ['customer', 'agent', 'support', 'admin']],
  ['GET', '/v1/wallet', 'getWallet', ['customer', 'agent']],
  ['GET', '/v1/wallet/transactions', 'getWalletTransactions', ['customer', 'agent']],
  ['POST', '/v1/wallet/top-ups', 'createTopUp', ['customer', 'agent']],
  ['POST', '/v1/admin/users/{id}/verification', 'updateUserVerification', ['admin']],
  ['GET', '/v1/billers', 'getBillers', ['customer', 'agent']],
  ['GET', '/v1/billers/{code}', 'getBillerByCode', ['customer', 'agent']],
  ['GET', '/v1/admin/billers', 'listAdminBillers', ['admin']],
  ['POST', '/v1/admin/billers', 'createBiller', ['admin']],
  ['GET', '/v1/admin/billers/{id}', 'getAdminBiller', ['admin']],
  ['PATCH', '/v1/admin/billers/{id}', 'updateBiller', ['admin']],
  ['POST', '/v1/admin/billers/{id}/disable', 'disableBiller', ['admin']],
  ['POST', '/v1/admin/billers/{id}/services', 'createBillerService', ['admin']],
  ['PATCH', '/v1/admin/services/{id}', 'updateBillerService', ['admin']],
  ['POST', '/v1/payments/inquiries', 'createPaymentInquiry', ['customer', 'agent']],
  ['GET', '/v1/payments', 'getPayments', ['customer', 'agent']],
  ['POST', '/v1/payments', 'createPayment', ['customer', 'agent']],
  ['GET', '/v1/payments/{reference}', 'getPayment', ['customer', 'agent']],
  ['POST', '/v1/agent/payments', 'createAgentPayment', ['agent']],
  ['GET', '/v1/support/payments/{reference}', 'getSupportPayment', ['support']],
  ['POST', '/v1/payments/{reference}/refund-requests', 'createRefundRequest', ['customer']],
  ['POST', '/v1/support/refund-requests/{id}/approve', 'approveRefundRequest', ['support']],
  ['POST', '/v1/callbacks/topupnet', 'topUpNetCallback', ['biller']],
  ['GET', '/v1/admin/fee-rules', 'getFeeRules', ['admin']],
  ['PUT', '/v1/admin/fee-rules/{id}', 'updateFeeRule', ['admin']],
  ['GET', '/v1/admin/promotions', 'getPromotions', ['admin']],
  ['POST', '/v1/admin/promotions', 'createPromotion', ['admin']],
  ['PUT', '/v1/admin/settings/{key}', 'updateSetting', ['admin']],
  ['POST', '/v1/support/users/{id}/block', 'blockUser', ['support']],
  ['POST', '/v1/support/users/{id}/unblock', 'unblockUser', ['support']],
  ['GET', '/v1/notifications', 'getNotifications', ['customer']],
  ['POST', '/v1/admin/reconciliation/run', 'runReconciliation', ['admin']],
  ['GET', '/v1/support/reconciliation/items', 'getReconciliationItems', ['support']],
  ['PATCH', '/v1/support/reconciliation/items/{id}', 'updateReconciliationItem', ['support']],
  ['GET', '/v1/admin/audit-log', 'getAuditLogs', ['admin']],
  ['GET', '/v1/admin/reports/daily-totals', 'getDailyTotals', ['admin']],
  ['GET', '/v1/agent/customers/lookup', 'lookupCustomer', ['agent']],
  ['GET', '/v1/admin/users', 'listUsers', ['admin']],
  ['POST', '/v1/admin/users', 'createUser', ['admin']],
  ['GET', '/v1/support/users', 'searchSupportUsers', ['support']],
  ['GET', '/v1/support/payments', 'searchSupportPayments', ['support']],
  ['GET', '/v1/refund-requests', 'getMyRefundRequests', ['customer']],
  ['GET', '/v1/support/refund-requests', 'getRefundRequests', ['support']],
  ['POST', '/v1/support/refund-requests/{id}/reject', 'rejectRefundRequest', ['support']],
  ['POST', '/v1/admin/billers/{id}/enable', 'enableBiller', ['admin']],
  ['PATCH', '/v1/admin/promotions/{id}', 'updatePromotion', ['admin']],
  ['GET', '/v1/admin/settings', 'getSettings', ['admin']],
  ['GET', '/v1/admin/reconciliation/jobs', 'getReconciliationJobs', ['admin']],
  ['GET', '/v1/admin/reconciliation/jobs/{id}', 'getReconciliationJob', ['admin']],
  ['GET', '/health', 'getHealth', ['public']],
] as const

const EXPECTED_SCHEMAS = [
  'Error',
  'ValidationError',
  'Money',
  'Pagination',
  'RegisterRequest',
  'LoginRequest',
  'AuthResponse',
  'User',
  'CurrentAccountResponse',
  'Wallet',
  'WalletTransaction',
  'WalletTransactionPage',
  'TopUpRequest',
  'TopUp',
  'InputField',
  'BillerService',
  'Biller',
  'BillerDetails',
  'BillerCreateRequest',
  'BillerUpdateRequest',
  'ServiceCreateRequest',
  'ServiceUpdateRequest',
  'PaymentStatus',
  'InquiryRequest',
  'InquiryResponse',
  'PaymentRequest',
  'Payment',
  'PaymentError',
  'PaymentPage',
  'PaymentHistory',
  'PaymentEvent',
  'PaymentHistoryEntry',
  'PaymentLedgerEntry',
  'PaymentEventPublication',
  'PaymentBiller',
  'PaymentService',
  'PaymentDetail',
  'RefundRequest',
  'TopUpNetCallback',
  'FeeRule',
  'Promotion',
  'Notification',
  'NotificationPage',
  'ReconciliationJob',
  'ReconciliationItem',
  'ReconciliationItemPage',
  'AuditLog',
  'AuditLogPage',
  'DailyReport',
  'AmountMode',
  'Percentage',
  'ErrorCode',
  'PaymentRejectionCode',
  'PaymentFailureCode',
  'CustomerLookup',
  'AdminUserCreateRequest',
  'SupportPaymentDetail',
  'Setting',
  'SettingList',
  'PromotionUpdateRequest',
  'UserPage',
  'RefundRequestPage',
  'AdminBillerPage',
  'PromotionPage',
  'ReconciliationJobPage',
] as const

// Compile-time guarantees that generated schema.d.ts covers every 1.1.0 path, operation, and schema.
type AssertPathCoverage = (typeof EXPECTED_PATHS)[number] extends keyof paths ? true : never
type AssertSchemaCoverage = (typeof EXPECTED_SCHEMAS)[number] extends keyof components['schemas']
  ? true
  : never
const _pathsCovered: AssertPathCoverage = true
const _schemasCovered: AssertSchemaCoverage = true
void _pathsCovered
void _schemasCovered

function loadSpec(): OpenApiDocument {
  const specPath = resolve(import.meta.dirname, '../../openapi/openapi.json')
  return JSON.parse(readFileSync(specPath, 'utf8')) as OpenApiDocument
}

describe('OpenAPI 1.1.0 contract coverage', () => {
  const spec = loadSpec()

  it('matches OpenAPI 3.1.0 and PayLink info version 1.1.0', () => {
    expect(spec.openapi).toBe('3.1.0')
    expect(spec.info.version).toBe('1.1.0')
  })

  it('covers all 47 paths without drift', () => {
    const actualPaths = Object.keys(spec.paths).sort()
    expect(actualPaths).toHaveLength(47)
    expect(actualPaths).toEqual([...EXPECTED_PATHS].sort())
  })

  it('covers all 52 operations with operationId and x-required-roles', () => {
    const actualOperations: Array<[string, string, string, string[]]> = []

    for (const [path, pathItem] of Object.entries(spec.paths)) {
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method]
        if (!operation) continue
        actualOperations.push([
          method.toUpperCase(),
          path,
          operation.operationId ?? '',
          operation['x-required-roles'] ?? [],
        ])
      }
    }

    expect(actualOperations).toHaveLength(52)

    const byKey = new Map(
      actualOperations.map(([method, path, operationId, roles]) => [
        `${method} ${path}`,
        { operationId, roles },
      ]),
    )

    for (const [method, path, operationId, roles] of EXPECTED_OPERATIONS) {
      const actual = byKey.get(`${method} ${path}`)
      expect(actual, `Missing operation ${method} ${path}`).toBeDefined()
      expect(actual?.operationId).toBe(operationId)
      expect(actual?.roles).toEqual([...roles])
    }
  })

  it('covers all 65 component schemas without drift', () => {
    const actualSchemas = Object.keys(spec.components.schemas).sort()
    expect(actualSchemas).toHaveLength(65)
    expect(actualSchemas).toEqual([...EXPECTED_SCHEMAS].sort())
  })
})
