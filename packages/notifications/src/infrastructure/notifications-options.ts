export type SmsFailureMode = 'retryable' | 'permanent';

export interface NotificationsOptions {
  readonly smsAlwaysFail: boolean;
  readonly smsFailureMode: SmsFailureMode;
}

export const NOTIFICATIONS_OPTIONS = Symbol('NOTIFICATIONS_OPTIONS');

const TRUTHY_VALUES = new Set(['true', '1', 'yes']);
const FAILURE_MODES: readonly SmsFailureMode[] = ['retryable', 'permanent'];

export function readNotificationsOptions(
  env: NodeJS.ProcessEnv = process.env,
): NotificationsOptions {
  const raw = env.NOTIFICATIONS_SMS_ALWAYS_FAIL?.trim().toLowerCase();
  const rawMode =
    env.NOTIFICATIONS_SMS_FAILURE_MODE?.trim().toLowerCase() || 'retryable';

  if (!(FAILURE_MODES as readonly string[]).includes(rawMode)) {
    throw new Error(
      `Invalid NOTIFICATIONS_SMS_FAILURE_MODE "${rawMode}". Expected one of: ${FAILURE_MODES.join(', ')}`,
    );
  }

  return {
    smsAlwaysFail: raw !== undefined && TRUTHY_VALUES.has(raw),
    smsFailureMode: rawMode as SmsFailureMode,
  };
}
