import { authHandlers } from './auth'
import { adminHandlers } from './admin'
import { billerHandlers } from './billers'
import { extendedHandlers } from './extended'
import { paymentHandlers } from './payments'
import { supportHandlers } from './support'
import { walletHandlers } from './wallet'

export const handlers = [
  ...authHandlers,
  ...walletHandlers,
  ...billerHandlers,
  ...paymentHandlers,
  ...supportHandlers,
  ...adminHandlers,
  ...extendedHandlers,
]
