import { authHandlers } from './auth'
import { billerHandlers } from './billers'
import { paymentHandlers } from './payments'
import { walletHandlers } from './wallet'

export const handlers = [
  ...authHandlers,
  ...walletHandlers,
  ...billerHandlers,
  ...paymentHandlers,
]
