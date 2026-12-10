export interface NotificationsOptions {
  readonly smsAlwaysFail: boolean;
}

export const NOTIFICATIONS_OPTIONS = Symbol('NOTIFICATIONS_OPTIONS');

const TRUTHY_VALUES = new Set(['true', '1', 'yes']);

export function readNotificationsOptions(
  env: NodeJS.ProcessEnv = process.env,
): NotificationsOptions {
  const raw = env.NOTIFICATIONS_SMS_ALWAYS_FAIL?.trim().toLowerCase();
  return {
    smsAlwaysFail: raw !== undefined && TRUTHY_VALUES.has(raw),
  };
}
