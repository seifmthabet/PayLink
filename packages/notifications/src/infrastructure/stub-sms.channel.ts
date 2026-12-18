import { Inject, Injectable, Optional } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';
import type {
  NotificationDeliveryResult,
  SmsNotificationChannel,
  SmsNotificationRequest,
} from '../application/notification-channel.port.js';
import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications-options.js';
import {
  StubDeliveryRecorder,
  type RecordedStubAttempt,
} from './stub-channel.support.js';

export const SMS_STUB_ALWAYS_FAIL_CODE = 'SMS_STUB_ALWAYS_FAIL';
export const SMS_STUB_ALWAYS_FAIL_MESSAGE =
  'SMS stub is configured to always fail';
export const SMS_INVALID_RECIPIENT_CODE = 'SMS_INVALID_RECIPIENT';
export const SMS_INVALID_RECIPIENT_MESSAGE =
  'SMS recipient is invalid or unreachable';

@Injectable()
export class StubSmsChannelAdapter implements SmsNotificationChannel {
  readonly channel = 'sms' as const;
  private readonly options: NotificationsOptions;
  private readonly recorder: StubDeliveryRecorder<SmsNotificationRequest>;

  constructor(
    @Optional()
    @Inject(NOTIFICATIONS_OPTIONS)
    options?: Partial<NotificationsOptions>,
    @Optional() clock: Clock = new SystemClock(),
  ) {
    this.options = {
      smsAlwaysFail: options?.smsAlwaysFail ?? false,
      smsFailureMode: options?.smsFailureMode ?? 'retryable',
    };
    this.recorder = new StubDeliveryRecorder<SmsNotificationRequest>(
      'sms',
      clock,
    );
  }

  async send(
    request: SmsNotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    if (this.options.smsAlwaysFail) {
      if (this.options.smsFailureMode === 'permanent') {
        return this.recorder.recordFailure(
          request,
          SMS_INVALID_RECIPIENT_CODE,
          SMS_INVALID_RECIPIENT_MESSAGE,
          false,
        );
      }
      return this.recorder.recordFailure(
        request,
        SMS_STUB_ALWAYS_FAIL_CODE,
        SMS_STUB_ALWAYS_FAIL_MESSAGE,
        true,
      );
    }

    return this.recorder.recordSuccess(request);
  }

  isAlwaysFailEnabled(): boolean {
    return this.options.smsAlwaysFail;
  }

  getRecordedDeliveries(): readonly RecordedStubAttempt<SmsNotificationRequest>[] {
    return this.recorder.getDeliveries();
  }

  getRecordedAttempts(): readonly RecordedStubAttempt<SmsNotificationRequest>[] {
    return this.recorder.getAttempts();
  }
}
