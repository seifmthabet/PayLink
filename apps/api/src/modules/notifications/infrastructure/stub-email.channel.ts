import { Injectable, Optional } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';
import type {
  EmailNotificationChannel,
  EmailNotificationRequest,
  NotificationDeliveryResult,
} from '../application/notification-channel.port.js';
import {
  StubDeliveryRecorder,
  type RecordedStubAttempt,
} from './stub-channel.support.js';

@Injectable()
export class StubEmailChannelAdapter implements EmailNotificationChannel {
  readonly channel = 'email' as const;
  private readonly recorder: StubDeliveryRecorder<EmailNotificationRequest>;

  constructor(@Optional() clock: Clock = new SystemClock()) {
    this.recorder = new StubDeliveryRecorder<EmailNotificationRequest>(
      'email',
      clock,
    );
  }

  async send(
    request: EmailNotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    return this.recorder.recordSuccess(request);
  }

  getRecordedDeliveries(): readonly RecordedStubAttempt<EmailNotificationRequest>[] {
    return this.recorder.getDeliveries();
  }

  getRecordedAttempts(): readonly RecordedStubAttempt<EmailNotificationRequest>[] {
    return this.recorder.getAttempts();
  }
}
