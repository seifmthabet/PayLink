import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type {
  Biller,
  BillerUpdateRequest,
  DailyReport,
  FeeRule,
} from '../../api/types'

/**
 * The contract has no admin biller list. The public catalog is the only list
 * endpoint, so the admin screen reads it; the real API allows only customer and
 * agent roles today (see PROGRESS.md), while the mock also accepts an admin.
 */
export function getAdminBillers(): Promise<Biller[]> {
  return callApi<{ data?: Biller[] }>(() =>
    apiClient.GET('/v1/billers'),
  ).then((body) => body.data ?? [])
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

export function disableBiller(id: string): Promise<Biller> {
  return callApi<Biller>(() =>
    apiClient.POST('/v1/admin/billers/{id}/disable', {
      params: { path: { id } },
    }),
  )
}

export function getFeeRules(): Promise<FeeRule[]> {
  return callApi<{ data?: FeeRule[] }>(() =>
    apiClient.GET('/v1/admin/fee-rules'),
  ).then((body) => body.data ?? [])
}

/**
 * The API takes a percentage as a JSON number between 0 and 1. The form keeps
 * it as a string; this is the only conversion point and it runs after the
 * rate pattern has been validated. It is a rate, never a money amount.
 */
export function rateFromInput(value: string): number {
  return Number(value)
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
