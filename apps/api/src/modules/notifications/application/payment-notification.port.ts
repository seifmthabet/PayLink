export const PAYMENT_NOTIFICATION_LOGGER = Symbol(
  'PAYMENT_NOTIFICATION_LOGGER',
);

export interface PaymentNotificationLogger {
  info(message: string, context: Record<string, unknown>): void;
  warn(message: string, context: Record<string, unknown>): void;
  error(message: string, context: Record<string, unknown>): void;
}
