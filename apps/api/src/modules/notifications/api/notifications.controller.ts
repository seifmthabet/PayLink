import {
  Controller,
  Get,
  Query,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { NotificationChannel, NotificationStatus } from '@repo/notifications';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';
import { ListNotificationsService } from '../application/list-notifications.service.js';
import {
  listNotificationsQuerySchema,
  type ListNotificationsQuery,
} from './notifications.schemas.js';

export interface NotificationResponse {
  readonly id: string;
  readonly type: NotificationChannel;
  readonly title: string;
  readonly message: string;
  readonly status: NotificationStatus;
  readonly createdAt: Date;
}

export interface NotificationPageResponse {
  readonly data: readonly NotificationResponse[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Roles(Role.Customer)
@Controller('v1/notifications')
@UsePipes(createRequestValidationPipe())
export class NotificationsController {
  constructor(private readonly notifications: ListNotificationsService) {}

  @ApiOperation({
    operationId: 'getNotifications',
    summary: 'Get my notifications',
  })
  @Get()
  async list(
    @Query({ schema: listNotificationsQuerySchema })
    query: ListNotificationsQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<NotificationPageResponse> {
    const page = await this.notifications.execute(
      user.id,
      query.page,
      query.limit,
    );
    return {
      data: page.items.map((item) => ({
        id: item.id,
        type: item.channel,
        title: item.title,
        message: item.message,
        status: item.status,
        createdAt: item.createdAt,
      })),
      pagination: {
        page: page.page,
        limit: page.limit,
        totalItems: page.totalItems,
        totalPages: page.totalPages,
      },
    };
  }
}
