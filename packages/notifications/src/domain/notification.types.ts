export const NOTIFICATION_CHANNELS = ['sms', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = [
  'pending',
  'sent',
  'failed',
  'undelivered',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const NOTIFICATION_ATTEMPT_STATUSES = ['sent', 'failed'] as const;
export type NotificationAttemptStatus =
  (typeof NOTIFICATION_ATTEMPT_STATUSES)[number];

export interface RenderedNotification {
  readonly templateCode: string;
  readonly eventType: string;
  readonly channel: NotificationChannel;
  readonly title: string;
  readonly message: string;
}
