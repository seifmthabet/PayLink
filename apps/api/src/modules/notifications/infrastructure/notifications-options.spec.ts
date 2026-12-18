import { readNotificationsOptions } from './notifications-options.js';

describe('readNotificationsOptions', () => {
  it('defaults smsAlwaysFail to false when unset or blank', () => {
    expect(readNotificationsOptions({})).toEqual({
      smsAlwaysFail: false,
      smsFailureMode: 'retryable',
    });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '   ' }),
    ).toEqual({ smsAlwaysFail: false, smsFailureMode: 'retryable' });
  });

  it('enables smsAlwaysFail only for explicit truthy values', () => {
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'true' }),
    ).toEqual({ smsAlwaysFail: true, smsFailureMode: 'retryable' });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'TRUE' }),
    ).toEqual({ smsAlwaysFail: true, smsFailureMode: 'retryable' });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '1' }),
    ).toEqual({ smsAlwaysFail: true, smsFailureMode: 'retryable' });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'false' }),
    ).toEqual({ smsAlwaysFail: false, smsFailureMode: 'retryable' });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '0' }),
    ).toEqual({ smsAlwaysFail: false, smsFailureMode: 'retryable' });
  });

  it('parses and validates NOTIFICATIONS_SMS_FAILURE_MODE', () => {
    expect(
      readNotificationsOptions({
        NOTIFICATIONS_SMS_ALWAYS_FAIL: 'true',
        NOTIFICATIONS_SMS_FAILURE_MODE: 'PERMANENT',
      }),
    ).toEqual({ smsAlwaysFail: true, smsFailureMode: 'permanent' });
    expect(() =>
      readNotificationsOptions({ NOTIFICATIONS_SMS_FAILURE_MODE: 'bogus' }),
    ).toThrow(/Invalid NOTIFICATIONS_SMS_FAILURE_MODE/);
  });
});
