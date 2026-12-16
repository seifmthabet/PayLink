import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { DEFAULT_LIMIT, listQueryKey } from '../../lib/pagination'
import {
  getAdminBiller,
  getAdminBillers,
  getAdminUsers,
  getAuditLogs,
  getDailyTotals,
  getFeeRules,
  getPromotions,
  getReconciliationJob,
  getReconciliationJobs,
  getSettings,
} from './api'
import type { AdminBillerStatus, AdminUserStatus } from './api'
import type { UserRole } from '../../api/types'

export const adminKeys = {
  all: ['admin'] as const,
  billers: ['admin', 'billers'] as const,
  billersPage: (
    page: number,
    limit: number,
    status: AdminBillerStatus,
  ) => ['admin', 'billers', { page, limit, status }] as const,
  billerDetail: (id: string) => ['admin', 'biller', id] as const,
  feeRules: ['admin', 'fee-rules'] as const,
  dailyTotals: (date: string) => ['admin', 'daily-totals', date] as const,
  usersAll: ['admin-users'] as const,
  users: (params: {
    page: number
    limit: number
    q?: string
    role?: UserRole
    status?: AdminUserStatus
  }) => listQueryKey('admin-users', params),
  promotionsAll: ['admin-promotions'] as const,
  promotions: (params: { page: number; limit: number }) =>
    listQueryKey('admin-promotions', params),
  settings: ['admin', 'settings'] as const,
  reconciliationJobsAll: ['admin-recon-jobs'] as const,
  reconciliationJobs: (params: { page: number; limit: number }) =>
    listQueryKey('admin-recon-jobs', params),
  reconciliationJob: (id: string) => ['admin-recon-job', id] as const,
  auditLogs: (params: {
    page: number
    limit: number
    actorId?: string
    action?: string
    from?: string
    to?: string
  }) => listQueryKey('admin-audit-logs', params),
}

export function useAdminBillersQuery(
  page = 1,
  limit = DEFAULT_LIMIT,
  status: AdminBillerStatus = 'all',
) {
  return useQuery({
    queryKey: adminKeys.billersPage(page, limit, status),
    queryFn: () => getAdminBillers(page, limit, status),
    placeholderData: keepPreviousData,
  })
}

export function useAdminBillerQuery(id: string) {
  return useQuery({
    queryKey: adminKeys.billerDetail(id),
    queryFn: () => getAdminBiller(id),
    enabled: id !== '',
  })
}

export function useFeeRulesQuery() {
  return useQuery({
    queryKey: adminKeys.feeRules,
    queryFn: getFeeRules,
  })
}

export function useDailyTotalsQuery(date: string) {
  return useQuery({
    queryKey: adminKeys.dailyTotals(date),
    queryFn: () => getDailyTotals(date),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
  })
}

export function useAdminUsersQuery(params: {
  page: number
  limit: number
  q?: string
  role?: UserRole
  status?: AdminUserStatus
}) {
  return useQuery({
    queryKey: adminKeys.users(params),
    queryFn: () => getAdminUsers(params),
    placeholderData: keepPreviousData,
  })
}

export function usePromotionsQuery(page: number, limit: number) {
  return useQuery({
    queryKey: adminKeys.promotions({ page, limit }),
    queryFn: () => getPromotions(page, limit),
    placeholderData: keepPreviousData,
  })
}

export function useSettingsQuery() {
  return useQuery({
    queryKey: adminKeys.settings,
    queryFn: getSettings,
  })
}

export function useReconciliationJobsQuery(page: number, limit: number) {
  return useQuery({
    queryKey: adminKeys.reconciliationJobs({ page, limit }),
    queryFn: () => getReconciliationJobs(page, limit),
    placeholderData: keepPreviousData,
  })
}

export function useReconciliationJobQuery(id: string) {
  return useQuery({
    queryKey: adminKeys.reconciliationJob(id),
    queryFn: () => getReconciliationJob(id),
    enabled: id !== '',
  })
}

export function useAuditLogsQuery(params: {
  page: number
  limit: number
  actorId?: string
  action?: string
  from?: string
  to?: string
}) {
  return useQuery({
    queryKey: adminKeys.auditLogs(params),
    queryFn: () => getAuditLogs(params),
    placeholderData: keepPreviousData,
  })
}
