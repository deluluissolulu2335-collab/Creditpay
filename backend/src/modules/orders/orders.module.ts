import { BadRequestException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { canTransitionOrder } from '../../common/constants/state-machines';
import { generateReference } from '../../common/utils/crypto.util';
import { serializeMoney } from '../../common/utils/money.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async createOrder(input: {
    userId: string;
    marketplaceId: string;
    amountMinor: bigint;
    currency?: string;
    externalOrderRef?: string;
    isDemo?: boolean;
    metadata?: Record<string, unknown>;
  }) {
    const order = await this.prisma.marketplaceOrder.create({
      data: {
        reference: generateReference('ORD'),
        userId: input.userId,
        marketplaceId: input.marketplaceId,
        externalOrderRef: input.externalOrderRef ?? null,
        amountMinor: input.amountMinor,
        currency: (input.currency ?? 'INR').toUpperCase(),
        status: OrderStatus.INITIATED,
        isDemo: input.isDemo ?? false,
        metadata: (input.metadata ?? undefined) as any,
      },
      include: { marketplace: { select: { id: true, slug: true, name: true, logoRef: true } } },
    });
    return this.serialize(order);
  }

  async transitionStatus(orderId: string, nextStatus: OrderStatus) {
    const order = await this.prisma.marketplaceOrder.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    }
    if (order.status === nextStatus) {
      return order;
    }
    if (!canTransitionOrder(order.status, nextStatus)) {
      throw new BadRequestException({
        code: 'INVALID_ORDER_TRANSITION',
        message: `Cannot transition order from ${order.status} to ${nextStatus}.`,
      });
    }
    return this.prisma.marketplaceOrder.update({
      where: { id: orderId },
      data: { status: nextStatus },
    });
  }

  async listForUser(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      this.prisma.marketplaceOrder.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          marketplace: { select: { id: true, slug: true, name: true, logoRef: true } },
          paymentIntents: { select: { id: true, reference: true, status: true }, take: 1 },
        },
      }),
      this.prisma.marketplaceOrder.count({ where: { userId } }),
    ]);
    return {
      items: rows.map((r) => this.serialize(r)),
      total,
      page,
      limit,
    };
  }

  async getForUser(userId: string, orderId: string) {
    const order = await this.prisma.marketplaceOrder.findFirst({
      where: { id: orderId, userId },
      include: {
        marketplace: { select: { id: true, slug: true, name: true, logoRef: true } },
        paymentIntents: { select: { id: true, reference: true, status: true, amountMinor: true, currency: true } },
      },
    });
    if (!order) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    }
    return {
      ...this.serialize(order),
      payments: order.paymentIntents.map((p) => ({
        id: p.id,
        reference: p.reference,
        status: p.status,
        amount: serializeMoney(p.amountMinor, p.currency),
      })),
    };
  }

  serialize(order: any) {
    return {
      id: order.id,
      reference: order.reference,
      marketplaceId: order.marketplaceId,
      marketplace: order.marketplace ?? null,
      externalOrderRef: order.externalOrderRef,
      settlementRef: order.settlementRef,
      amount: serializeMoney(order.amountMinor, order.currency),
      status: order.status,
      isDemo: order.isDemo,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    };
  }
}

@Module({
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
