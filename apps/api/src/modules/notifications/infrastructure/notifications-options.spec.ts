import { readNotificationsOptions } from './notifications-options.js';

describe('readNotificationsOptions', () => {
  it('defaults smsAlwaysFail to false when unset or blank', () => {
    expect(readNotificationsOptions({})).toEqual({ smsAlwaysFail: false });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '   ' }),
    ).toEqual({ smsAlwaysFail: false });
  });

  it('enables smsAlwaysFail only for explicit truthy values', () => {
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'true' }),
    ).toEqual({ smsAlwaysFail: true });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'TRUE' }),
    ).toEqual({ smsAlwaysFail: true });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '1' }),
    ).toEqual({ smsAlwaysFail: true });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: 'false' }),
    ).toEqual({ smsAlwaysFail: false });
    expect(
      readNotificationsOptions({ NOTIFICATIONS_SMS_ALWAYS_FAIL: '0' }),
    ).toEqual({ smsAlwaysFail: false });
  });
});
