import type {
  NotificationRecipientPage,
  NotificationRepository,
} from '@repo/notifications';

export class ListNotificationsService {
  constructor(private readonly repository: NotificationRepository) {}

  execute(
    recipientId: string,
    page: number,
    limit: number,
  ): Promise<NotificationRecipientPage> {
    return this.repository.listByRecipient(recipientId, page, limit);
  }
}
