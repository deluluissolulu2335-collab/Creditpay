import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LedgerEntryDirection, OrderStatus, PaymentMethodType, PaymentStatus } from '@prisma/client';
import { canTransitionPayment, LEDGER_ACCOUNT_CODES } from '../../common/constants/state-machines';
import { generateReference, randomToken } from '../../common/utils/crypto.util';
import { parseMinorUnits, serializeMoney } from '../../common/utils/money.util';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { FraudService } from '../fraud/fraud.module';
import { LedgerService } from '../ledger/ledger.module';
import { NotificationsService } from '../notifications/notifications.module';
import { OrdersService } from '../orders/orders.module';
import { RewardsService } from '../rewards/rewards.service';
import { CompleteDemoSetupDto, CreatePaymentIntentDto, RefundPaymentDto } from './dto/payments.dto';
import { PaymentProviderAdapter } from './payment-provider.interface';
import { SimulatedPaymentProvider } from './simulated-payment.provider';

@Injectable()
export class PaymentsService {
  private readonly providers = new Map<string, PaymentProviderAdapter>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly orders: OrdersService,
    private readonly rewards: RewardsService,
    private readonly fraud: FraudService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    simulatedProvider: SimulatedPaymentProvider,
  ) {
    this.providers.set(simulatedProvider.code, simulatedProvider);
  }

  private getProvider(code?: string): PaymentProviderAdapter {
    const selectedCode = (code ?? 'simulated').toLowerCase();
    const adapter = this.providers.get(selectedCode);
    if (!adapter) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_PAYMENT_PROVIDER',
        message: `Payment provider "${selectedCode}" is not configured.`,
      });
    }
    if (adapter.isDemo && !loadEnv().DEMO_MODE) {
      throw new ForbiddenException({
        code: 'DEMO_PROVIDER_DISABLED',
        message: 'Simulated payment provider is disabled outside DEMO_MODE.',
      });
    }
    return adapter;
  }

  async createIntent(userId: string, dto: CreatePaymentIntentDto) {
    const existing = await this.prisma.paymentIntent.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      include: { provider: { select: { code: true, name: true, isDemo: true } } },
    });
    if (existing) {
      if (existing.userId !== userId) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          message: 'Idempotency key already used.',
        });
      }
      return this.serializeIntent(existing);
    }

    const amountMinor = parseMinorUnits(dto.amountMinor);
    const currency = (dto.currency ?? loadEnv().DEFAULT_CURRENCY).toUpperCase();
    const adapter = this.getProvider(dto.providerCode);

    const providerRow = await this.prisma.paymentProvider.findUnique({ where: { code: adapter.code } });
    if (!providerRow || !providerRow.enabled) {
      throw new BadRequestException({
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Selected payment provider is unavailable.',
      });
    }

    let methodRef: string | undefined;
    if (dto.paymentMethodId) {
      const method = await this.prisma.paymentMethodReference.findFirst({
        where: { id: dto.paymentMethodId, userId, deletedAt: null },
      });
      if (!method) {
        throw new NotFoundException({
          code: 'PAYMENT_METHOD_NOT_FOUND',
          message: 'Authorized payment method not found.',
        });
      }
      methodRef = method.providerMethodRef;
    }

    const reference = generateReference('PAY');
    const risk = await this.fraud.assessPaymentAttempt(userId, reference, amountMinor);

    const providerResp = await adapter.createIntent({
      reference,
      amountMinor,
      currency,
      description: dto.description,
      paymentMethodRef: methodRef,
    });

    const intent = await this.prisma.paymentIntent.create({
      data: {
        reference,
        idempotencyKey: dto.idempotencyKey,
        userId,
        providerId: providerRow.id,
        paymentMethodId: dto.paymentMethodId ?? null,
        orderId: dto.orderId ?? null,
        providerRef: providerResp.providerRef,
        amountMinor,
        currency,
        status: providerResp.status,
        description: dto.description ?? null,
        clientToken: providerResp.clientToken,
        checkoutUrl: providerResp.checkoutUrl ?? null,
        isDemo: adapter.isDemo,
        metadata: { riskScore: risk.score, flaggedForReview: risk.flaggedForReview },
      },
      include: { provider: { select: { code: true, name: true, isDemo: true } } },
    });

    if (dto.orderId) {
      await this.orders.transitionStatus(dto.orderId, OrderStatus.PAYMENT_PENDING).catch(() => undefined);
    }

    await this.notifications.emit({
      userId,
      eventType: 'PAYMENT_INITIATED',
      title: 'Payment initiated',
      body: `Payment ${reference} for ${serializeMoney(amountMinor, currency).formatted} awaits authorization.`,
      dedupeKey: `pay_init_${intent.id}`,
    });

    return this.serializeIntent(intent);
  }

  async confirmIntent(userId: string, intentId: string) {
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, userId },
      include: { provider: true },
    });
    if (!intent) {
      throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment intent not found.' });
    }
    if (intent.status === PaymentStatus.CAPTURED || intent.status === PaymentStatus.SETTLED) {
      return this.serializeIntent(intent);
    }
    if (!canTransitionPayment(intent.status, PaymentStatus.CAPTURED)) {
      throw new BadRequestException({
        code: 'INVALID_PAYMENT_TRANSITION',
        message: `Cannot confirm payment in status ${intent.status}.`,
      });
    }

    const adapter = this.getProvider(intent.provider.code);
    const result = await adapter.confirmIntent(intent.providerRef ?? intent.reference);

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: result.status },
        include: { provider: { select: { code: true, name: true, isDemo: true } } },
      });

      await tx.paymentAuthorization.upsert({
        where: { paymentIntentId: intent.id },
        update: {},
        create: {
          paymentIntentId: intent.id,
          providerAuthRef: result.authRef,
          amountMinor: intent.amountMinor,
          currency: intent.currency,
        },
      });

      await tx.paymentCapture.create({
        data: {
          paymentIntentId: intent.id,
          providerCaptureRef: result.captureRef,
          amountMinor: intent.amountMinor,
          currency: intent.currency,
        },
      });

      await tx.paymentTransaction.create({
        data: {
          paymentIntentId: intent.id,
          reference: generateReference('TXN'),
          providerTxnRef: result.captureRef,
          type: 'CAPTURE',
          amountMinor: intent.amountMinor,
          currency: intent.currency,
          status: PaymentStatus.CAPTURED,
          isDemo: intent.isDemo,
        },
      });

      await this.ledger.createJournal(
        {
          eventRef: `payment_capture_${intent.id}`,
          transactionRef: intent.reference,
          description: `Authorized payment captured (${intent.reference})`,
          currency: intent.currency,
          isDemo: intent.isDemo,
          lines: [
            {
              accountCode: LEDGER_ACCOUNT_CODES.ASSET_PAYMENT_CLEARING,
              direction: LedgerEntryDirection.DEBIT,
              amountMinor: intent.amountMinor,
              memo: 'Receivable from payment provider',
            },
            {
              accountCode: LEDGER_ACCOUNT_CODES.LIABILITY_MERCHANT_PAYABLE,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: intent.amountMinor,
              memo: 'Merchant/marketplace payable',
            },
          ],
        },
        tx,
      );

      return saved;
    });

    if (updated.orderId) {
      await this.orders.transitionStatus(updated.orderId, OrderStatus.PAYMENT_CONFIRMED).catch(() => undefined);
    }

    await this.rewards.accrueRewardForPayment({
      userId,
      paymentIntentId: updated.id,
      orderId: updated.orderId,
      sourceEventRef: `pay_capture_${updated.id}`,
      amountMinor: updated.amountMinor,
      currency: updated.currency,
      isDemo: updated.isDemo,
    });

    await this.notifications.emit({
      userId,
      eventType: 'PAYMENT_COMPLETED',
      title: 'Payment confirmed',
      body: `Payment ${updated.reference} for ${serializeMoney(updated.amountMinor, updated.currency).formatted} succeeded.`,
      dedupeKey: `pay_done_${updated.id}`,
    });

    await this.audit.log({
      actorId: userId,
      action: 'PAYMENT_CAPTURED',
      resource: 'PaymentIntent',
      resourceId: updated.id,
      metadata: { reference: updated.reference, isDemo: updated.isDemo },
    });

    return this.serializeIntent(updated);
  }

  async cancelIntent(userId: string, intentId: string) {
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, userId },
      include: { provider: true },
    });
    if (!intent) {
      throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment intent not found.' });
    }
    if (!canTransitionPayment(intent.status, PaymentStatus.CANCELLED)) {
      throw new BadRequestException({
        code: 'INVALID_PAYMENT_TRANSITION',
        message: `Cannot cancel payment in status ${intent.status}.`,
      });
    }
    const adapter = this.getProvider(intent.provider.code);
    await adapter.cancelIntent(intent.providerRef ?? intent.reference);

    const updated = await this.prisma.paymentIntent.update({
      where: { id: intent.id },
      data: { status: PaymentStatus.CANCELLED },
      include: { provider: { select: { code: true, name: true, isDemo: true } } },
    });
    if (updated.orderId) {
      await this.orders.transitionStatus(updated.orderId, OrderStatus.CANCELLED).catch(() => undefined);
    }
    return this.serializeIntent(updated);
  }

  async refundIntent(userId: string, intentId: string, dto: RefundPaymentDto) {
    const existingRefund = await this.prisma.paymentRefund.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existingRefund) {
      return {
        id: existingRefund.id,
        reference: existingRefund.reference,
        amount: serializeMoney(existingRefund.amountMinor, existingRefund.currency),
        status: existingRefund.status,
      };
    }

    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, userId },
      include: { provider: true, refunds: true },
    });
    if (!intent) {
      throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment intent not found.' });
    }
    if (intent.status !== PaymentStatus.CAPTURED && intent.status !== PaymentStatus.SETTLED) {
      throw new BadRequestException({
        code: 'REFUND_NOT_ALLOWED',
        message: `Cannot refund payment in status ${intent.status}.`,
      });
    }

    const alreadyRefunded = intent.refunds.reduce((sum, r) => sum + r.amountMinor, 0n);
    const refundAmount = dto.amountMinor ? parseMinorUnits(dto.amountMinor) : intent.amountMinor - alreadyRefunded;
    if (refundAmount <= 0n || alreadyRefunded + refundAmount > intent.amountMinor) {
      throw new BadRequestException({
        code: 'INVALID_REFUND_AMOUNT',
        message: 'Refund amount exceeds remaining refundable balance.',
      });
    }

    const adapter = this.getProvider(intent.provider.code);
    const providerRefund = await adapter.refundIntent(intent.providerRef ?? intent.reference, refundAmount, dto.reason);
    const isFullRefund = alreadyRefunded + refundAmount === intent.amountMinor;

    const refund = await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentRefund.create({
        data: {
          paymentIntentId: intent.id,
          reference: generateReference('REF'),
          idempotencyKey: dto.idempotencyKey,
          providerRefundRef: providerRefund.providerRefundRef,
          amountMinor: refundAmount,
          currency: intent.currency,
          reason: dto.reason ?? 'Customer requested refund',
          status: providerRefund.status,
          isDemo: intent.isDemo,
        },
      });

      if (isFullRefund) {
        await tx.paymentIntent.update({
          where: { id: intent.id },
          data: { status: PaymentStatus.REFUNDED },
        });
      }

      await this.ledger.createJournal(
        {
          eventRef: `payment_refund_${created.id}`,
          transactionRef: created.reference,
          description: `Refund processed for ${intent.reference}`,
          currency: intent.currency,
          isDemo: intent.isDemo,
          lines: [
            {
              accountCode: LEDGER_ACCOUNT_CODES.LIABILITY_MERCHANT_PAYABLE,
              direction: LedgerEntryDirection.DEBIT,
              amountMinor: refundAmount,
              memo: 'Reduce merchant payable for refund',
            },
            {
              accountCode: LEDGER_ACCOUNT_CODES.ASSET_PAYMENT_CLEARING,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: refundAmount,
              memo: 'Clearing adjustment for refund',
            },
          ],
        },
        tx,
      );

      return created;
    });

    await this.rewards.reverseRewardsForPayment(intent.id, `Payment refund ${refund.reference}`);
    if (intent.orderId && isFullRefund) {
      await this.orders.transitionStatus(intent.orderId, OrderStatus.REFUND_PENDING).catch(() => undefined);
      await this.orders.transitionStatus(intent.orderId, OrderStatus.REFUNDED).catch(() => undefined);
    }

    await this.notifications.emit({
      userId,
      eventType: 'REFUND_INITIATED',
      title: 'Refund processed',
      body: `Refund ${refund.reference} for ${serializeMoney(refundAmount, intent.currency).formatted} was recorded.`,
      dedupeKey: `refund_${refund.id}`,
    });

    return {
      id: refund.id,
      reference: refund.reference,
      amount: serializeMoney(refund.amountMinor, refund.currency),
      status: refund.status,
      isFullRefund,
      isDemo: refund.isDemo,
    };
  }

  async getById(userId: string, intentId: string) {
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, userId },
      include: {
        provider: { select: { code: true, name: true, isDemo: true } },
        refunds: true,
        paymentMethod: { select: { id: true, brand: true, last4: true, type: true } },
      },
    });
    if (!intent) {
      throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    }
    return {
      ...this.serializeIntent(intent),
      paymentMethod: intent.paymentMethod,
      refunds: intent.refunds.map((r) => ({
        id: r.id,
        reference: r.reference,
        amount: serializeMoney(r.amountMinor, r.currency),
        status: r.status,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async getHistory(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      this.prisma.paymentIntent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { provider: { select: { code: true, name: true, isDemo: true } } },
      }),
      this.prisma.paymentIntent.count({ where: { userId } }),
    ]);
    return {
      items: rows.map((r) => this.serializeIntent(r)),
      total,
      page,
      limit,
    };
  }

  // ---- Tokenized Payment Methods (ZERO raw card data) ----

  async listPaymentMethods(userId: string) {
    const methods = await this.prisma.paymentMethodReference.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      include: { provider: { select: { code: true, name: true, isDemo: true } } },
    });
    return methods.map((m) => ({
      id: m.id,
      type: m.type,
      brand: m.brand,
      last4: m.last4,
      expiryMonth: m.expiryMonth,
      expiryYear: m.expiryYear,
      holderLabel: m.holderLabel,
      isDefault: m.isDefault,
      provider: m.provider,
      isDemo: m.isDemo,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async createSetupSession(userId: string, dto: CompleteDemoSetupDto) {
    const adapter = this.getProvider('simulated');
    const session = await adapter.createSetupSession(userId);
    const provider = await this.prisma.paymentProvider.findUnique({ where: { code: adapter.code } });

    // In DEMO_MODE, optionally persist a simulated tokenized reference immediately
    // so the college demo works end-to-end without an external payment gateway redirect.
    let createdMethod = null;
    if (loadEnv().DEMO_MODE && provider && session.simulatedMethodPreview) {
      const saved = await this.prisma.paymentMethodReference.create({
        data: {
          userId,
          providerId: provider.id,
          providerMethodRef: `${session.simulatedMethodPreview.providerMethodRef}_${randomToken(4)}`,
          type: PaymentMethodType.CARD_TOKEN,
          brand: (dto.brand ?? session.simulatedMethodPreview.brand).toUpperCase(),
          last4: dto.last4 ?? session.simulatedMethodPreview.last4,
          expiryMonth: session.simulatedMethodPreview.expiryMonth,
          expiryYear: session.simulatedMethodPreview.expiryYear,
          holderLabel: dto.holderLabel ?? 'Authorized Demo Method',
          isDemo: true,
        },
      });
      createdMethod = {
        id: saved.id,
        brand: saved.brand,
        last4: saved.last4,
        holderLabel: saved.holderLabel,
        isDemo: true,
      };
    }

    return {
      setupSessionId: session.setupSessionId,
      clientToken: session.clientToken,
      hostedUrl: session.hostedUrl,
      expiresAt: session.expiresAt,
      isDemo: adapter.isDemo,
      tokenizedMethod: createdMethod,
    };
  }

  async deletePaymentMethod(userId: string, id: string) {
    const updated = await this.prisma.paymentMethodReference.updateMany({
      where: { id, userId, deletedAt: null },
      data: { deletedAt: new Date(), isDefault: false },
    });
    if (updated.count === 0) {
      throw new NotFoundException({
        code: 'PAYMENT_METHOD_NOT_FOUND',
        message: 'Payment method not found.',
      });
    }
    return { deleted: true };
  }

  /**
   * Used by authenticated webhook processor (idempotent status transition).
   */
  async applyProviderWebhookStatus(providerRef: string, nextStatus: PaymentStatus) {
    const intent = await this.prisma.paymentIntent.findUnique({ where: { providerRef } });
    if (!intent) return { matched: false };
    if (intent.status === nextStatus) return { matched: true, unchanged: true };
    if (!canTransitionPayment(intent.status, nextStatus)) {
      return { matched: true, rejectedTransition: `${intent.status}->${nextStatus}` };
    }
    await this.prisma.paymentIntent.update({
      where: { id: intent.id },
      data: { status: nextStatus },
    });
    if (nextStatus === PaymentStatus.DISPUTED) {
      await this.rewards.reverseRewardsForPayment(intent.id, 'Payment disputed via provider webhook');
    }
    return { matched: true, updatedTo: nextStatus };
  }

  private serializeIntent(intent: any) {
    return {
      id: intent.id,
      reference: intent.reference,
      providerRef: intent.providerRef,
      orderId: intent.orderId,
      amount: serializeMoney(intent.amountMinor, intent.currency),
      fee: serializeMoney(intent.feeMinor ?? 0n, intent.currency),
      status: intent.status,
      description: intent.description,
      clientToken: intent.clientToken,
      checkoutUrl: intent.checkoutUrl,
      provider: intent.provider ?? null,
      isDemo: intent.isDemo,
      createdAt: intent.createdAt.toISOString(),
      updatedAt: intent.updatedAt.toISOString(),
    };
  }
}
