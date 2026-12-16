import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type {
  AdminBillerPage,
  AdminUserCreateRequest,
  AuditLogPage,
  Biller,
  BillerCreateRequest,
  BillerDetails,
  BillerService,
  BillerUpdateRequest,
  DailyReport,
  FeeRule,
  Percentage,
  Promotion,
  PromotionPage,
  PromotionUpdateRequest,
  ReconciliationJob,
  ReconciliationJobPage,
  ServiceCreateRequest,
  ServiceUpdateRequest,
  Setting,
  User,
  UserPage,
  UserRole,
} from '../../api/types'
import { clampLimit, clampPage, DEFAULT_LIMIT } from '../../lib/pagination'

export type AdminBillerStatus = 'all' | 'active' | 'inactive'
export type AdminUserStatus = 'active' | 'blocked'
export type VerificationLevel = NonNullable<User['verificationLevel']>

export function getAdminBillers(
  page = 1,
  limit = DEFAULT_LIMIT,
  status: AdminBillerStatus = 'all',
): Promise<AdminBillerPage> {
  return callApi<AdminBillerPage>(() =>
    apiClient.GET('/v1/admin/billers', {
      params: {
        query: { status, page: clampPage(page), limit: clampLimit(limit) },
      },
    }),
  )
}

export function getAdminBiller(id: string): Promise<BillerDetails> {
  return callApi<BillerDetails>(() =>
    apiClient.GET('/v1/admin/billers/{id}', {
      params: { path: { id } },
    }),
  )
}

export function createBiller(input: BillerCreateRequest): Promise<Biller> {
  return callApi<Biller>(() =>
    apiClient.POST('/v1/admin/billers', {
      body: input,
    }),
  )
}

export function updateBiller(
  id: string,
  input: BillerUpdateRequest,
): Promise<Biller> {
  return callApi<Biller>(() =>
    apiClient.PATCH('/v1/admin/billers/{id}', {
      params: { path: { id } },
      body: input,
    }),
  )
}

export function enableBiller(id: string): Promise<Biller> {
  return callApi<Biller>(() =>
    apiClient.POST('/v1/admin/billers/{id}/enable', {
      params: { path: { id } },
    }),
  )
}

export function disableBiller(id: string): Promise<Biller> {
  return callApi<Biller>(() =>
    apiClient.POST('/v1/admin/billers/{id}/disable', {
      params: { path: { id } },
    }),
  )
}

export function createBillerService(
  billerId: string,
  input: ServiceCreateRequest,
): Promise<BillerService> {
  return callApi<BillerService>(() =>
    apiClient.POST('/v1/admin/billers/{id}/services', {
      params: { path: { id: billerId } },
      body: input,
    }),
  )
}

export function updateBillerService(
  serviceId: string,
  input: ServiceUpdateRequest,
): Promise<BillerService> {
  return callApi<BillerService>(() =>
    apiClient.PATCH('/v1/admin/services/{id}', {
      params: { path: { id: serviceId } },
      body: input,
    }),
  )
}

export function getFeeRules(): Promise<FeeRule[]> {
  return callApi<{ data?: FeeRule[] }>(() =>
    apiClient.GET('/v1/admin/fee-rules'),
  ).then((body) => body.data ?? [])
}

/**
 * OpenAPI 1.1.0 represents Percentage as a decimal string ("1.5" = 1.5%).
 * Keep the validated decimal string intact without converting through float.
 */
export function rateFromInput(value: string): Percentage {
  return value.trim()
}

function bodyForRule(rule: FeeRule): FeeRule {
  if (rule.type === 'fixed') {
    return { type: 'fixed', fixedAmount: rule.fixedAmount }
  }
  if (rule.type === 'percentage') {
    return {
      type: 'percentage',
      percentage: rule.percentage,
      minimumFee: rule.minimumFee,
    }
  }
  return { type: 'tiered', tiers: rule.tiers }
}

export function updateFeeRule(id: string, rule: FeeRule): Promise<FeeRule> {
  return callApi<FeeRule>(() =>
    apiClient.PUT('/v1/admin/fee-rules/{id}', {
      params: { path: { id } },
      body: bodyForRule(rule),
    }),
  )
}

export function getDailyTotals(date: string): Promise<DailyReport> {
  return callApi<DailyReport>(() =>
    apiClient.GET('/v1/admin/reports/daily-totals', {
      params: { query: { date } },
    }),
  )
}

export function getAdminUsers(params: {
  page: number
  limit: number
  q?: string
  role?: UserRole
  status?: AdminUserStatus
}): Promise<UserPage> {
  return callApi<UserPage>(() =>
    apiClient.GET('/v1/admin/users', {
      params: {
        query: {
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.q ? { q: params.q } : {}),
          ...(params.role ? { role: params.role } : {}),
          ...(params.status ? { status: params.status } : {}),
        },
      },
    }),
  )
}

export function createStaffUser(input: AdminUserCreateRequest): Promise<User> {
  return callApi<User>(() =>
    apiClient.POST('/v1/admin/users', {
      body: input,
    }),
  )
}

export function setUserVerification(
  userId: string,
  level: VerificationLevel,
): Promise<User> {
  return callApi<User>(() =>
    apiClient.POST('/v1/admin/users/{id}/verification', {
      params: { path: { id: userId } },
      body: { level },
    }),
  )
}

export function getPromotions(
  page = 1,
  limit = DEFAULT_LIMIT,
): Promise<PromotionPage> {
  return callApi<PromotionPage>(() =>
    apiClient.GET('/v1/admin/promotions', {
      params: { query: { page: clampPage(page), limit: clampLimit(limit) } },
    }),
  )
}

export function createPromotion(input: Promotion): Promise<Promotion> {
  return callApi<Promotion>(() =>
    apiClient.POST('/v1/admin/promotions', {
      body: input,
    }),
  )
}

export function updatePromotion(
  id: string,
  input: PromotionUpdateRequest,
): Promise<Promotion> {
  return callApi<Promotion>(() =>
    apiClient.PATCH('/v1/admin/promotions/{id}', {
      params: { path: { id } },
      body: input,
    }),
  )
}

export function getSettings(): Promise<Setting[]> {
  return callApi<{ data?: Setting[] }>(() =>
    apiClient.GET('/v1/admin/settings'),
  ).then((body) => body.data ?? [])
}

export function updateSetting(
  key: string,
  value: string | number | boolean,
): Promise<Setting> {
  return callApi<Setting>(() =>
    apiClient.PUT('/v1/admin/settings/{key}', {
      params: { path: { key } },
      body: { value },
    }),
  )
}

export function runReconciliation(
  businessDate: string,
): Promise<ReconciliationJob> {
  return callApi<ReconciliationJob>(() =>
    apiClient.POST('/v1/admin/reconciliation/run', {
      body: { businessDate },
    }),
  )
}

export function getReconciliationJobs(
  page = 1,
  limit = DEFAULT_LIMIT,
): Promise<ReconciliationJobPage> {
  return callApi<ReconciliationJobPage>(() =>
    apiClient.GET('/v1/admin/reconciliation/jobs', {
      params: { query: { page: clampPage(page), limit: clampLimit(limit) } },
    }),
  )
}

export function getReconciliationJob(id: string): Promise<ReconciliationJob> {
  return callApi<ReconciliationJob>(() =>
    apiClient.GET('/v1/admin/reconciliation/jobs/{id}', {
      params: { path: { id } },
    }),
  )
}

export function getAuditLogs(params: {
  page: number
  limit: number
  actorId?: string
  action?: string
  from?: string
  to?: string
}): Promise<AuditLogPage> {
  return callApi<AuditLogPage>(() =>
    apiClient.GET('/v1/admin/audit-log', {
      params: {
        query: {
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.actorId ? { actorId: params.actorId } : {}),
          ...(params.action ? { action: params.action } : {}),
          ...(params.from ? { from: params.from } : {}),
          ...(params.to ? { to: params.to } : {}),
        },
      },
    }),
  )
}
