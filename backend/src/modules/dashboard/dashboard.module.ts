import { Controller, Get, Module, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VerificationStatus } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/auth.decorators';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { serializeMoney } from '../../common/utils/money.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { PaymentsService } from '../payments/payments.service';
import { RewardsModule } from '../rewards/rewards.module';
import { RewardsService } from '../rewards/rewards.service';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly rewards: RewardsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('overview')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    const [profile, latestKyc, mfa, paymentMethods, recentPayments, rewardsOverview, activeSessionsCount, unreadNotifications] =
      await Promise.all([
        this.prisma.userProfile.findUnique({ where: { userId: user.id } }),
        this.prisma.identityVerification.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } }),
        this.prisma.mFAConfiguration.findUnique({ where: { userId: user.id }, select: { enabled: true } }),
        this.payments.listPaymentMethods(user.id),
        this.payments.getHistory(user.id, 1, 5),
        this.rewards.getOverview(user.id),
        this.prisma.userSession.count({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
        this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
      ]);

    return {
      greeting: {
        firstName: profile?.firstName ?? 'Customer',
        isDemo: user.isDemo,
      },
      accountStatus: {
        verificationStatus: latestKyc?.status ?? VerificationStatus.NOT_STARTED,
        mfaEnabled: Boolean(mfa?.enabled),
        activeSessions: activeSessionsCount,
        unreadNotifications,
      },
      paymentActivity: {
        totalTransactions: recentPayments.total,
        recentTransactions: recentPayments.items,
      },
      rewards: {
        payable: rewardsOverview.payable,
        pending: rewardsOverview.pending,
        paid: rewardsOverview.paid,
        activeCampaign: rewardsOverview.activeCampaign,
      },
      connectedPaymentMethods: paymentMethods,
      notice: user.isDemo
        ? 'DEMO MODE: All amounts, payment methods, and rewards shown are illustrative only.'
        : undefined,
    };
  }

  @Get('activity')
  async activity(@CurrentUser() user: AuthenticatedUser) {
    const [payments, rewards, securityEvents] = await Promise.all([
      this.prisma.paymentIntent.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.rewardAllocation.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.securityEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);

    const feed = [
      ...payments.map((p) => ({
        id: p.id,
        kind: 'PAYMENT',
        title: p.description ?? p.reference,
        status: p.status,
        amount: serializeMoney(p.amountMinor, p.currency),
        isDemo: p.isDemo,
        occurredAt: p.createdAt.toISOString(),
      })),
      ...rewards.map((r) => ({
        id: r.id,
        kind: 'REWARD',
        title: `Eligible reward (${r.reference})`,
        status: r.status,
        amount: serializeMoney(r.amountMinor, r.currency),
        isDemo: user.isDemo,
        occurredAt: r.createdAt.toISOString(),
      })),
      ...securityEvents.map((s) => ({
        id: s.id,
        kind: 'SECURITY',
        title: s.eventType,
        status: s.severity,
        amount: null,
        isDemo: user.isDemo,
        occurredAt: s.createdAt.toISOString(),
      })),
    ].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1));

    return feed.slice(0, 25);
  }

  @Get('payment-methods')
  paymentMethods(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.listPaymentMethods(user.id);
  }

  @Get('rewards')
  dashboardRewards(@CurrentUser() user: AuthenticatedUser) {
    return this.rewards.getOverview(user.id);
  }

  @Get('notifications')
  dashboardNotifications(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.listForUser(user.id, 30);
  }

  @Patch('notifications/:id/read')
  markNotificationRead(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(user.id, id);
  }

  @Get('transactions')
  transactions(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationDto) {
    return this.payments.getHistory(user.id, query.page, query.limit);
  }
}

@Module({
  imports: [PaymentsModule, RewardsModule, NotificationsModule],
  controllers: [DashboardController],
})
export class DashboardModule {}
