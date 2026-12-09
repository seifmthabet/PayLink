# 0016. Notifications Infrastructure, Channel Ports, Templates, and Persistence

- Status: Accepted
- Date: 2026-12-09

## Context

FR-22 requires PayLink to notify customers across SMS, email, and push channels on payment completion and failure, and FR-23 builds retry and failure-tracking semantics on top of durable delivery attempt records. Before implementing the RabbitMQ notification consumer and retry worker, the `notifications` module needs:

1. Framework-free channel ports for SMS, email, and push notifications so delivery logic stays decoupled from concrete transport providers.
2. Deterministic stub adapters for local development and automated testing, including an SMS stub that can be configured to always fail.
3. Event-keyed notification templates that reuse `@repo/contracts` `Envelope<T>`, `PaymentCompleted`, and `PaymentFailed` payloads.
4. PostgreSQL persistence for notification records (`notifications.notifications`) and delivery attempts (`notifications.notification_attempts`).

## Decision

1. **Hexagonal `notifications` module (`src/modules/notifications`)**:
   - `domain/notification.types.ts` and `domain/notification-templates.ts` stay framework-free and define `NotificationChannel` (`'sms' | 'email' | 'push'`), `NotificationStatus` (`'pending' | 'sent' | 'failed' | 'undelivered'`), and `NOTIFICATION_TEMPLATES` keyed by `'payment.completed'` and `'payment.failed'`.
   - `application/notification-channel.port.ts` exports explicit per-channel ports (`SmsNotificationChannel`, `EmailNotificationChannel`, `PushNotificationChannel`) and tokens (`SMS_NOTIFICATION_CHANNEL`, `EMAIL_NOTIFICATION_CHANNEL`, `PUSH_NOTIFICATION_CHANNEL`) returning a discriminated `NotificationDeliveryResult` (`'sent' | 'failed'`).
   - `application/notification.repository.port.ts` defines `NOTIFICATION_REPOSITORY` (`NotificationRepository`) for creating notifications, recording attempts atomically, and loading notifications with their attempts.

2. **Deterministic stub channel adapters**:
   - `StubSmsChannelAdapter`, `StubEmailChannelAdapter`, and `StubPushChannelAdapter` live in `infrastructure/` and share a `StubDeliveryRecorder` with an injectable `Clock` so message IDs (`stub-<channel>-<seq>`) and timestamps are deterministic in tests.
   - `StubSmsChannelAdapter` reads `NOTIFICATIONS_OPTIONS` (`NOTIFICATIONS_SMS_ALWAYS_FAIL` via `readNotificationsOptions()`, defaulting to `false`). When enabled, every `send()` call returns `{ status: 'failed', channel: 'sms', errorCode: 'SMS_STUB_ALWAYS_FAIL', ... }` without throwing.

3. **PostgreSQL schema (`notifications.notifications` and `notifications.notification_attempts`)**:
   - Defined in `infrastructure/notifications.schema.ts` under `pgSchema('notifications')`, matching the module-per-schema rule.
   - `notification_attempts.notification_id` references `notifications.id` with `ON DELETE CASCADE`, enforced alongside a unique `(notification_id, attempt_number)` index and `CHECK` constraints for channels, statuses, and non-negative/positive counters.
   - `recipient_id` and `payment_id` remain logical references to `accounts` and `payments` to preserve strict cross-module isolation.

## Consequences

- Future notification consumer and retry work (FR-22 / FR-23) can inject `SMS_NOTIFICATION_CHANNEL`, `EMAIL_NOTIFICATION_CHANNEL`, `PUSH_NOTIFICATION_CHANNEL`, `NOTIFICATION_REPOSITORY`, and `renderNotificationFromEnvelope` without changing module boundaries.
- Real provider adapters (Twilio, SES, FCM, etc.) can replace the stubs inside `NotificationsModule` without touching `domain/` or `application/`.
- `GetPaymentByReferenceService` (`payments`) continues to return `notifications: []` until the notification consumer populates records and a read port is wired.
