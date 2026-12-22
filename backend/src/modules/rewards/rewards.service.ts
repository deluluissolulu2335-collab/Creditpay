import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LedgerEntryDirection, PayoutStatus, RewardStatus, VerificationStatus } from '@prisma/client';
import { LEDGER_ACCOUNT_CODES } from '../../common/constants/state-machines';
import { generateReference } from '../../common/utils/crypto.util';
import { calculateRewardSplit, parseMinorUnits, serializeMoney } from '../../common/utils/money.util';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.module';
import { NotificationsService } from '../notifications/notifications.module';
import { CreatePayoutRequestDto } from './dto/rewards.dto';

@Injectable()
export class RewardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
  ) {}

  async ensureAccount(userId: string, currency = 'INR') {
    const isDemo = loadEnv().DEMO_MODE;
    return this.prisma.rewardAccount.upsert({
      where: { userId },
      update: {},
      create: { userId, currency, isDemo },
    });
  }

  /**
   * Allocates an eligible reward deterministically using BigInt basis points.
   * Duplicate allocations are strictly prevented via unique sourceEventRef.
   */
  async accrueRewardForPayment(input: {
    userId: string;
    paymentIntentId: string;
    orderId?: string | null;
    sourceEventRef: string;
    amountMinor: bigint;
    currency: string;
    isDemo: boolean;
  }) {
    const existing = await this.prisma.rewardCalculation.findUnique({
      where: { sourceEventRef: input.sourceEventRef },
      include: { allocations: true },
    });
    if (existing) return existing;

    const now = new Date();
    const campaign = await this.prisma.rewardCampaign.findFirst({
      where: {
        active: true,
        currency: input.currency.toUpperCase(),
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!campaign) return null;

    const split = calculateRewardSplit(
      input.amountMinor,
      campaign.totalBps,
      campaign.platformBps,
      campaign.participantBps,
    );
    if (split.totalRewardMinor <= 0n) return null;

    const account = await this.ensureAccount(input.userId, input.currency);

    const calc = await this.prisma.$transaction(async (tx) => {
      const created = await tx.rewardCalculation.create({
        data: {
          reference: generateReference('RWC'),
          sourceEventRef: input.sourceEventRef,
          campaignId: campaign.id,
          paymentIntentId: input.paymentIntentId,
          orderId: input.orderId ?? null,
          baseAmountMinor: input.amountMinor,
          currency: input.currency,
          totalBps: campaign.totalBps,
          platformBps: campaign.platformBps,
          participantBps: campaign.participantBps,
          totalRewardMinor: split.totalRewardMinor,
          platformRewardMinor: split.platformRewardMinor,
          participantMinor: split.participantMinor,
          status: RewardStatus.PENDING,
          isDemo: input.isDemo,
          allocations: {
            create: [
              {
                reference: generateReference('RWA'),
                accountId: account.id,
                userId: input.userId,
                recipientType: 'PARTICIPANT',
                amountMinor: split.participantMinor,
                currency: input.currency,
                status: RewardStatus.PENDING,
              },
            ],
          },
        },
        include: { allocations: true },
      });

      await tx.rewardAccount.update({
        where: { id: account.id },
        data: { pendingMinor: { increment: split.participantMinor } },
      });

      await tx.rewardTransaction.create({
        data: {
          reference: generateReference('RWT'),
          accountId: account.id,
          type: 'ACCRUAL',
          status: RewardStatus.PENDING,
          amountMinor: split.participantMinor,
          currency: input.currency,
          eventRef: input.sourceEventRef,
          note: `Pending reward from campaign ${campaign.code}`,
        },
      });

      await this.ledger.createJournal(
        {
          eventRef: `reward_accrual_${input.sourceEventRef}`,
          transactionRef: created.reference,
          description: `Reward accrual (${campaign.code}) — pending liability`,
          currency: input.currency,
          isDemo: input.isDemo,
          lines: [
            {
              accountCode: LEDGER_ACCOUNT_CODES.EXPENSE_REWARDS_PROMO,
              direction: LedgerEntryDirection.DEBIT,
              amountMinor: split.totalRewardMinor,
              memo: 'Total promotional reward accrual',
            },
            {
              accountCode: LEDGER_ACCOUNT_CODES.LIABILITY_REWARDS_PENDING,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: split.participantMinor,
              memo: 'Eligible participant share (pending)',
            },
            {
              accountCode: LEDGER_ACCOUNT_CODES.REVENUE_REWARD_SHARE,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: split.platformRewardMinor,
              memo: 'Platform reward allocation',
            },
          ],
        },
        tx,
      );

      return created;
    });

    await this.notifications.emit({
      userId: input.userId,
      eventType: 'REWARD_ACCRUED',
      title: 'Eligible reward calculated',
      body: `A pending reward of ${serializeMoney(split.participantMinor, input.currency).formatted} was recorded.`,
      dedupeKey: `reward_accrued_${calc.id}`,
    });

    return calc;
  }

  /**
   * Reverses pending/payable reward allocations when a payment is refunded or disputed.
   */
  async reverseRewardsForPayment(paymentIntentId: string, reason: string) {
    const calculations = await this.prisma.rewardCalculation.findMany({
      where: {
        paymentIntentId,
        status: { in: [RewardStatus.PENDING, RewardStatus.APPROVED, RewardStatus.PAYABLE] },
      },
      include: { allocations: true },
    });

    for (const calc of calculations) {
      await this.prisma.$transaction(async (tx) => {
        await tx.rewardCalculation.update({
          where: { id: calc.id },
          data: { status: RewardStatus.REVERSED },
        });
        for (const alloc of calc.allocations) {
          if (alloc.status === RewardStatus.REVERSED || alloc.status === RewardStatus.PAID) continue;
          await tx.rewardAllocation.update({
            where: { id: alloc.id },
            data: { status: RewardStatus.REVERSED, reversedAt: new Date() },
          });
          await tx.rewardAccount.update({
            where: { id: alloc.accountId },
            data:
              alloc.status === RewardStatus.PENDING
                ? {
                    pendingMinor: { decrement: alloc.amountMinor },
                    reversedMinor: { increment: alloc.amountMinor },
                  }
                : alloc.status === RewardStatus.APPROVED
                  ? {
                      approvedMinor: { decrement: alloc.amountMinor },
                      reversedMinor: { increment: alloc.amountMinor },
                    }
                  : {
                      payableMinor: { decrement: alloc.amountMinor },
                      reversedMinor: { increment: alloc.amountMinor },
                    },
          });
          await tx.rewardTransaction.create({
            data: {
              reference: generateReference('RWT'),
              accountId: alloc.accountId,
              type: 'REVERSAL',
              status: RewardStatus.REVERSED,
              amountMinor: alloc.amountMinor,
              currency: alloc.currency,
              eventRef: `reversal_${calc.reference}`,
              note: reason,
            },
          });
        }
      });
    }
  }

  async getActiveCampaignConfig() {
    const env = loadEnv();
    try {
      const now = new Date();
      const campaign = await this.prisma.rewardCampaign.findFirst({
        where: {
          active: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
        orderBy: { createdAt: 'desc' },
      });
      if (campaign) {
        return {
          available: true,
          code: campaign.code,
          name: campaign.name,
          totalBps: campaign.totalBps,
          platformBps: campaign.platformBps,
          participantBps: campaign.participantBps,
          currency: campaign.currency,
          isDemo: campaign.isDemo,
        };
      }
    } catch {
      // Smooth fallback to configured default bps when DB is offline.
    }
    return {
      available: true,
      code: 'DEFAULT_RATES',
      name: 'Configured Standard Rewards',
      totalBps: env.DEFAULT_REWARD_TOTAL_BPS,
      platformBps: env.DEFAULT_REWARD_PLATFORM_BPS,
      participantBps: env.DEFAULT_REWARD_PARTICIPANT_BPS,
      currency: env.DEFAULT_CURRENCY,
      isDemo: env.DEMO_MODE,
    };
  }

  async getOverview(userId: string) {
    const account = await this.ensureAccount(userId);
    const activeCampaign = await this.prisma.rewardCampaign.findFirst({
      where: { active: true },
      orderBy: { createdAt: 'desc' },
    });

    return {
      isDemo: account.isDemo,
      currency: account.currency,
      pending: serializeMoney(account.pendingMinor, account.currency),
      approved: serializeMoney(account.approvedMinor, account.currency),
      payable: serializeMoney(account.payableMinor, account.currency),
      paid: serializeMoney(account.paidMinor, account.currency),
      reversed: serializeMoney(account.reversedMinor, account.currency),
      notice:
        'Pending rewards are NOT withdrawable balances. Only approved payable rewards qualify for payout requests.',
      activeCampaign: activeCampaign
        ? {
            code: activeCampaign.code,
            name: activeCampaign.name,
            totalPercent: `${(activeCampaign.totalBps / 100).toFixed(1)}%`,
            platformPercent: `${(activeCampaign.platformBps / 100).toFixed(1)}%`,
            participantPercent: `${(activeCampaign.participantBps / 100).toFixed(1)}%`,
            isDemo: activeCampaign.isDemo,
          }
        : null,
    };
  }

  async getHistory(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      this.prisma.rewardAllocation.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { calculation: { include: { campaign: { select: { code: true, name: true } } } } },
      }),
      this.prisma.rewardAllocation.count({ where: { userId } }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        reference: r.reference,
        status: r.status,
        amount: serializeMoney(r.amountMinor, r.currency),
        campaign: r.calculation.campaign,
        baseAmount: serializeMoney(r.calculation.baseAmountMinor, r.calculation.currency),
        totalBps: r.calculation.totalBps,
        participantBps: r.calculation.participantBps,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
    };
  }

  async getById(userId: string, id: string) {
    const row = await this.prisma.rewardAllocation.findFirst({
      where: { id, userId },
      include: { calculation: { include: { campaign: true } } },
    });
    if (!row) {
      throw new NotFoundException({ code: 'REWARD_NOT_FOUND', message: 'Reward record not found.' });
    }
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      amount: serializeMoney(row.amountMinor, row.currency),
      calculation: {
        reference: row.calculation.reference,
        baseAmount: serializeMoney(row.calculation.baseAmountMinor, row.calculation.currency),
        totalReward: serializeMoney(row.calculation.totalRewardMinor, row.calculation.currency),
        platformReward: serializeMoney(row.calculation.platformRewardMinor, row.calculation.currency),
        participantReward: serializeMoney(row.calculation.participantMinor, row.calculation.currency),
        campaignCode: row.calculation.campaign.code,
      },
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getEligibility(userId: string) {
    const [account, latestKyc] = await Promise.all([
      this.ensureAccount(userId),
      this.prisma.identityVerification.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    ]);
    const kycVerified = latestKyc?.status === VerificationStatus.VERIFIED;
    return {
      kycVerified,
      kycStatus: latestKyc?.status ?? VerificationStatus.NOT_STARTED,
      payableAmount: serializeMoney(account.payableMinor, account.currency),
      eligibleForPayout: kycVerified && account.payableMinor > 0n,
      reasons: [
        ...(kycVerified ? [] : ['Identity verification must be completed before requesting payouts.']),
        ...(account.payableMinor > 0n ? [] : ['No payable rewards available (pending rewards cannot be withdrawn).']),
      ],
    };
  }

  async getPayouts(userId: string) {
    const account = await this.ensureAccount(userId);
    const payouts = await this.prisma.rewardPayout.findMany({
      where: { accountId: account.id },
      orderBy: { createdAt: 'desc' },
    });
    return payouts.map((p) => ({
      id: p.id,
      reference: p.reference,
      amount: serializeMoney(p.amountMinor, p.currency),
      status: p.status,
      destinationLabel: p.destinationLabel,
      isDemo: p.isDemo,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  async createPayoutRequest(userId: string, dto: CreatePayoutRequestDto) {
    const existing = await this.prisma.rewardPayout.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) {
      return {
        id: existing.id,
        reference: existing.reference,
        amount: serializeMoney(existing.amountMinor, existing.currency),
        status: existing.status,
        isDemo: existing.isDemo,
      };
    }

    const amountMinor = parseMinorUnits(dto.amountMinor);
    const latestKyc = await this.prisma.identityVerification.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    if (latestKyc?.status !== VerificationStatus.VERIFIED) {
      throw new BadRequestException({
        code: 'KYC_REQUIRED_FOR_PAYOUT',
        message: 'Identity verification must be completed before requesting a reward payout.',
      });
    }

    const payout = await this.prisma.$transaction(async (tx) => {
      const account = await tx.rewardAccount.findUnique({ where: { userId } });
      if (!account) {
        throw new ConflictException({
          code: 'INSUFFICIENT_PAYABLE_REWARDS',
          message: 'Insufficient payable reward balance. Pending rewards are not withdrawable.',
        });
      }

      // Atomic conditional debit prevents concurrent double-payout race conditions.
      const debited = await tx.rewardAccount.updateMany({
        where: { id: account.id, payableMinor: { gte: amountMinor } },
        data: { payableMinor: { decrement: amountMinor } },
      });
      if (debited.count === 0) {
        throw new ConflictException({
          code: 'INSUFFICIENT_PAYABLE_REWARDS',
          message: 'Insufficient payable reward balance. Pending rewards are not withdrawable.',
        });
      }

      const created = await tx.rewardPayout.create({
        data: {
          reference: generateReference('PAYOUT'),
          idempotencyKey: dto.idempotencyKey,
          accountId: account.id,
          amountMinor,
          currency: account.currency,
          status: PayoutStatus.REQUESTED,
          destinationLabel: dto.destinationLabel ?? 'Verified payout destination',
          isDemo: loadEnv().DEMO_MODE,
        },
      });

      await tx.rewardTransaction.create({
        data: {
          reference: generateReference('RWT'),
          accountId: account.id,
          type: 'PAYOUT',
          status: RewardStatus.PAYABLE,
          amountMinor,
          currency: account.currency,
          eventRef: created.reference,
          note: 'Payout requested from payable balance',
        },
      });

      return created;
    });

    return {
      id: payout.id,
      reference: payout.reference,
      amount: serializeMoney(payout.amountMinor, payout.currency),
      status: payout.status,
      isDemo: payout.isDemo,
      createdAt: payout.createdAt.toISOString(),
    };
  }
}
