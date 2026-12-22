import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  MarketplaceIntegrationStatus,
  RiskAlertStatus,
  RoleName,
  UserStatus,
} from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AuthenticatedUser, CurrentUser, RequireMfa, Roles } from '../../common/decorators/auth.decorators';
import { PaginationDto, paginateMeta } from '../../common/dto/pagination.dto';
import { serializeMoney } from '../../common/utils/money.util';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { LedgerModule, LedgerService } from '../ledger/ledger.module';

class UpdateUserStatusDto {
  @IsEnum(UserStatus)
  status!: UserStatus;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

class CreateRewardCampaignDto {
  @IsString() @MaxLength(40) code!: string;
  @IsString() @MaxLength(100) name!: string;
  @IsString() @MaxLength(300) description!: string;
  @IsInt() @Min(0) @Max(1000) totalBps!: number;
  @IsInt() @Min(0) @Max(1000) platformBps!: number;
  @IsInt() @Min(0) @Max(1000) participantBps!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class UpdateMarketplaceDto {
  @IsOptional() @IsEnum(MarketplaceIntegrationStatus) integrationStatus?: MarketplaceIntegrationStatus;
  @IsOptional() @IsBoolean() checkoutAvailable?: boolean;
  @IsOptional() @IsString() @MaxLength(240) description?: string;
}

class ReviewRiskAlertDto {
  @IsEnum(RiskAlertStatus) status!: RiskAlertStatus;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles(RoleName.ADMIN)
@RequireMfa()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  @Get('dashboard')
  async dashboard() {
    const [usersCount, paymentsCount, openAlerts, marketplacesCount, pendingRewardsAgg] =
      await Promise.all([
        this.prisma.user.count({ where: { deletedAt: null } }),
        this.prisma.paymentIntent.count(),
        this.prisma.riskAlert.count({ where: { status: RiskAlertStatus.OPEN } }),
        this.prisma.marketplace.count(),
        this.prisma.rewardAccount.aggregate({ _sum: { pendingMinor: true, payableMinor: true } }),
      ]);

    return {
      usersCount,
      paymentsCount,
      openRiskAlerts: openAlerts,
      marketplacesCount,
      rewardsPending: serializeMoney(pendingRewardsAgg._sum.pendingMinor ?? 0n, 'INR'),
      rewardsPayable: serializeMoney(pendingRewardsAgg._sum.payableMinor ?? 0n, 'INR'),
    };
  }

  @Get('users')
  async listUsers(@Query() query: PaginationDto) {
    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          status: true,
          isDemo: true,
          emailVerifiedAt: true,
          createdAt: true,
          roles: { select: { role: true } },
          profile: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.user.count(),
    ]);
    return {
      items: rows.map((u) => ({ ...u, roles: u.roles.map((r) => r.role) })),
      meta: paginateMeta(total, query.page, query.limit),
    };
  }

  @Get('users/:id')
  async getUser(@Param('id', ParseUUIDPipe) id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        status: true,
        isDemo: true,
        emailVerifiedAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        createdAt: true,
        roles: { select: { role: true } },
        profile: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 3 },
      },
    });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    return { ...user, roles: user.roles.map((r) => r.role) };
  }

  @Patch('users/:id/status')
  async updateUserStatus(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    const updated = await this.prisma.user.update({
      where: { id },
      data: { status: dto.status },
      select: { id: true, email: true, status: true },
    });
    await this.audit.logAdminAction(admin.id, 'UPDATE_USER_STATUS', 'User', id, dto.reason, {
      newStatus: dto.status,
    });
    return withMessage(updated, 'User status updated.');
  }

  @Get('payments')
  async listPayments(@Query() query: PaginationDto) {
    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.paymentIntent.findMany({
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, email: true } },
          provider: { select: { code: true, name: true } },
        },
      }),
      this.prisma.paymentIntent.count(),
    ]);
    return {
      items: rows.map((p) => ({
        id: p.id,
        reference: p.reference,
        status: p.status,
        amount: serializeMoney(p.amountMinor, p.currency),
        user: p.user,
        provider: p.provider,
        isDemo: p.isDemo,
        createdAt: p.createdAt.toISOString(),
      })),
      meta: paginateMeta(total, query.page, query.limit),
    };
  }

  @Get('payments/:id')
  async getPayment(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.paymentIntent.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true } },
        provider: true,
        refunds: true,
        disputes: true,
        transactions: true,
      },
    });
    if (!p) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    return {
      id: p.id,
      reference: p.reference,
      status: p.status,
      amount: serializeMoney(p.amountMinor, p.currency),
      user: p.user,
      provider: { code: p.provider.code, name: p.provider.name, isDemo: p.provider.isDemo },
      refunds: p.refunds.map((r) => ({ ...r, amountMinor: r.amountMinor.toString() })),
      disputes: p.disputes.map((d) => ({ ...d, amountMinor: d.amountMinor.toString() })),
      transactions: p.transactions.map((t) => ({ ...t, amountMinor: t.amountMinor.toString() })),
      isDemo: p.isDemo,
      createdAt: p.createdAt.toISOString(),
    };
  }

  @Get('rewards')
  async listRewards(@Query() query: PaginationDto) {
    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.rewardCalculation.findMany({
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: { campaign: { select: { code: true, name: true } } },
      }),
      this.prisma.rewardCalculation.count(),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        reference: r.reference,
        status: r.status,
        campaign: r.campaign,
        baseAmount: serializeMoney(r.baseAmountMinor, r.currency),
        totalReward: serializeMoney(r.totalRewardMinor, r.currency),
        platformReward: serializeMoney(r.platformRewardMinor, r.currency),
        participantReward: serializeMoney(r.participantMinor, r.currency),
        isDemo: r.isDemo,
        createdAt: r.createdAt.toISOString(),
      })),
      meta: paginateMeta(total, query.page, query.limit),
    };
  }

  @Get('reward-campaigns')
  listCampaigns() {
    return this.prisma.rewardCampaign.findMany({ orderBy: { createdAt: 'desc' } });
  }

  @Post('reward-campaigns')
  async createCampaign(@CurrentUser() admin: AuthenticatedUser, @Body() dto: CreateRewardCampaignDto) {
    if (dto.platformBps + dto.participantBps !== dto.totalBps) {
      throw new BadRequestException({
        code: 'INVALID_REWARD_SPLIT',
        message: 'platformBps + participantBps must equal totalBps.',
      });
    }
    const created = await this.prisma.rewardCampaign.create({
      data: {
        code: dto.code.toUpperCase(),
        name: dto.name,
        description: dto.description,
        totalBps: dto.totalBps,
        platformBps: dto.platformBps,
        participantBps: dto.participantBps,
        active: dto.active ?? true,
        startsAt: new Date(),
      },
    });
    await this.audit.logAdminAction(admin.id, 'CREATE_REWARD_CAMPAIGN', 'RewardCampaign', created.id);
    return withMessage(created, 'Reward campaign created.');
  }

  @Get('marketplaces')
  listMarketplaces() {
    return this.prisma.marketplace.findMany({
      orderBy: { name: 'asc' },
      include: { integrations: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
  }

  @Patch('marketplaces/:id')
  async updateMarketplace(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMarketplaceDto,
  ) {
    const updated = await this.prisma.marketplace.update({
      where: { id },
      data: {
        ...(dto.integrationStatus !== undefined ? { integrationStatus: dto.integrationStatus } : {}),
        ...(dto.checkoutAvailable !== undefined ? { checkoutAvailable: dto.checkoutAvailable } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
      },
    });
    await this.audit.logAdminAction(admin.id, 'UPDATE_MARKETPLACE', 'Marketplace', id, undefined, { ...dto });
    return withMessage(updated, 'Marketplace updated.');
  }

  @Get('risk-alerts')
  async listRiskAlerts(@Query() query: PaginationDto) {
    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.riskAlert.findMany({
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, email: true } }, assessment: true },
      }),
      this.prisma.riskAlert.count(),
    ]);
    return { items: rows, meta: paginateMeta(total, query.page, query.limit) };
  }

  @Patch('risk-alerts/:id')
  async reviewRiskAlert(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewRiskAlertDto,
  ) {
    const updated = await this.prisma.riskAlert.update({
      where: { id },
      data: {
        status: dto.status,
        notes: dto.notes ?? null,
        reviewedBy: admin.id,
        reviewedAt: new Date(),
      },
    });
    await this.audit.logAdminAction(admin.id, 'REVIEW_RISK_ALERT', 'RiskAlert', id, dto.notes, {
      status: dto.status,
    });
    return withMessage(updated, 'Risk alert reviewed.');
  }

  @Get('audit-logs')
  async listAuditLogs(@Query() query: PaginationDto) {
    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: { actor: { select: { id: true, email: true } } },
      }),
      this.prisma.auditLog.count(),
    ]);
    return { items: rows, meta: paginateMeta(total, query.page, query.limit) };
  }

  @Post('reconciliation/ledger')
  async runLedgerReconciliation(@CurrentUser() admin: AuthenticatedUser) {
    const report = await this.ledger.reconcileLedger('INR');
    await this.audit.logAdminAction(admin.id, 'RUN_LEDGER_RECONCILIATION', 'ReconciliationRecord', report.reference);
    return withMessage(report, 'Ledger reconciliation completed.');
  }
}

@Module({
  imports: [LedgerModule],
  controllers: [AdminController],
})
export class AdminModule {}
