import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { DEFAULT_LIMIT, nextPageFromMeta } from '../../lib/pagination'
import { getWallet, getWalletTransactions } from './api'

export const WALLET_PAGE_SIZE = DEFAULT_LIMIT

export const walletKeys = {
  all: ['wallet'] as const,
  balance: ['wallet', 'balance'] as const,
  transactions: ['wallet', 'transactions'] as const,
}

export function useWalletQuery() {
  return useQuery({
    queryKey: walletKeys.balance,
    queryFn: getWallet,
  })
}

/**
 * The wallet history endpoint is page/limit (no cursor in the contract), so
 * "load more" advances a page number rather than a cursor.
 */
export function useWalletTransactionsQuery() {
  return useInfiniteQuery({
    queryKey: walletKeys.transactions,
    queryFn: ({ pageParam }) =>
      getWalletTransactions(pageParam, WALLET_PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => nextPageFromMeta(lastPage.pagination),
  })
}
