import { Injectable, Logger, Module } from '@nestjs/common';
import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface EmitNotificationInput {
  userId: string;
  eventType: string;
  title: string;
  body: string;
  dedupeKey: string;
  channel?: NotificationChannel;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async emit(input: EmitNotificationInput): Promise<void> {
    const channel = input.channel ?? NotificationChannel.IN_APP;
    try {
      await this.prisma.notification.upsert({
        where: { dedupeKey: input.dedupeKey },
        update: {},
        create: {
          userId: input.userId,
          channel,
          eventType: input.eventType,
          title: input.title,
          body: input.body,
          status: NotificationStatus.SENT,
          dedupeKey: input.dedupeKey,
          metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
      if (channel !== NotificationChannel.IN_APP) {
        this.logger.log(`[Simulated ${channel}] ${input.eventType} → user=${input.userId}`);
      }
    } catch (err) {
      this.logger.warn(
        `Notification emit failed for ${input.dedupeKey}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async listForUser(userId: string, limit = 25) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 100),
    });
  }

  async markRead(userId: string, notificationId: string) {
    await this.prisma.notification.updateMany({
      where: { id: notificationId, userId, readAt: null },
      data: { readAt: new Date(), status: NotificationStatus.READ },
    });
    return { read: true };
  }
}

@Module({
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
