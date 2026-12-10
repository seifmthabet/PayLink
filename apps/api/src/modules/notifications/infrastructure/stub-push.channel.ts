import { Injectable, Optional } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';
import type {
  NotificationDeliveryResult,
  PushNotificationChannel,
  PushNotificationRequest,
} from '../application/notification-channel.port.js';
import {
  StubDeliveryRecorder,
  type RecordedStubAttempt,
} from './stub-channel.support.js';

@Injectable()
export class StubPushChannelAdapter implements PushNotificationChannel {
  readonly channel = 'push' as const;
  private readonly recorder: StubDeliveryRecorder<PushNotificationRequest>;

  constructor(@Optional() clock: Clock = new SystemClock()) {
    this.recorder = new StubDeliveryRecorder<PushNotificationRequest>(
      'push',
      clock,
    );
  }

  async send(
    request: PushNotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    return this.recorder.recordSuccess(request);
  }

  getRecordedDeliveries(): readonly RecordedStubAttempt<PushNotificationRequest>[] {
    return this.recorder.getDeliveries();
  }

  getRecordedAttempts(): readonly RecordedStubAttempt<PushNotificationRequest>[] {
    return this.recorder.getAttempts();
  }
}
