import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PaymentStatus, Prisma } from '@prisma/client';
import { Request } from 'express';
import { Public } from '../../common/decorators/auth.decorators';
import { sha256Hex, verifyWebhookSignature } from '../../common/utils/crypto.util';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PaymentsModule } from '../payments/payments.module';
import { PaymentsService } from '../payments/payments.service';

@Injectable()
export class WebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
  ) {}

  async handlePaymentWebhook(
    providerCode: string,
    rawBody: Buffer,
    timestamp: string | undefined,
    signature: string | undefined,
    payload: Record<string, unknown>,
  ) {
    const env = loadEnv();
    const secret = providerCode === 'simulated' ? env.WEBHOOK_SECRET_SIMULATED : undefined;
    if (!secret) {
      throw new NotFoundException({
        code: 'UNKNOWN_WEBHOOK_PROVIDER',
        message: `No webhook configuration for provider "${providerCode}".`,
      });
    }

    const valid = verifyWebhookSignature(rawBody, timestamp, signature, secret, env.WEBHOOK_TOLERANCE_SECONDS);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Webhook signature verification failed or timestamp outside replay window.',
      });
    }

    const provider = await this.prisma.paymentProvider.findUnique({ where: { code: providerCode } });
    if (!provider) {
      throw new NotFoundException({ code: 'PROVIDER_NOT_FOUND', message: 'Payment provider not found.' });
    }

    const externalEventId = String(payload.eventId ?? '');
    const eventType = String(payload.eventType ?? 'unknown');
    if (!externalEventId) {
      throw new BadRequestException({ code: 'MISSING_EVENT_ID', message: 'Webhook eventId is required.' });
    }

    // Idempotency / replay protection via unique (providerId, externalEventId)
    const duplicate = await this.prisma.paymentWebhookEvent.findUnique({
      where: { providerId_externalEventId: { providerId: provider.id, externalEventId } },
    });
    if (duplicate) {
      return { received: true, duplicate: true, eventId: externalEventId };
    }

    const event = await this.prisma.paymentWebhookEvent.create({
      data: {
        providerId: provider.id,
        externalEventId,
        eventType,
        signatureValid: true,
        payloadHash: sha256Hex(rawBody),
        payload: payload as Prisma.InputJsonValue,
      },
    });

    const data = (payload.data ?? {}) as Record<string, unknown>;
    const providerRef = typeof data.providerRef === 'string' ? data.providerRef : undefined;
    const statusMap: Record<string, PaymentStatus> = {
      'payment.authorized': PaymentStatus.AUTHORIZED,
      'payment.captured': PaymentStatus.CAPTURED,
      'payment.settled': PaymentStatus.SETTLED,
      'payment.failed': PaymentStatus.FAILED,
      'payment.disputed': PaymentStatus.DISPUTED,
    };

    let outcome: unknown = { ignored: true };
    if (providerRef && statusMap[eventType]) {
      outcome = await this.payments.applyProviderWebhookStatus(providerRef, statusMap[eventType]);
    }

    await this.prisma.paymentWebhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date() },
    });

    return { received: true, duplicate: false, eventId: externalEventId, outcome };
  }

  async handleMarketplaceWebhook(
    slug: string,
    rawBody: Buffer,
    timestamp: string | undefined,
    signature: string | undefined,
    payload: Record<string, unknown>,
  ) {
    const env = loadEnv();
    const valid = verifyWebhookSignature(
      rawBody,
      timestamp,
      signature,
      env.WEBHOOK_SECRET_MARKETPLACE_DEMO,
      env.WEBHOOK_TOLERANCE_SECONDS,
    );
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Marketplace webhook signature verification failed.',
      });
    }

    const mp = await this.prisma.marketplace.findUnique({ where: { slug } });
    if (!mp) throw new NotFoundException({ code: 'MARKETPLACE_NOT_FOUND', message: 'Marketplace not found.' });

    const externalEventId = String(payload.eventId ?? '');
    if (!externalEventId) {
      throw new BadRequestException({ code: 'MISSING_EVENT_ID', message: 'eventId is required.' });
    }

    const exists = await this.prisma.marketplaceEvent.findUnique({
      where: { marketplaceId_externalEventId: { marketplaceId: mp.id, externalEventId } },
    });
    if (exists) return { received: true, duplicate: true };

    await this.prisma.marketplaceEvent.create({
      data: {
        marketplaceId: mp.id,
        externalEventId,
        eventType: String(payload.eventType ?? 'unknown'),
        payload: payload as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });
    return { received: true, duplicate: false };
  }
}

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Public()
  @Post('payments/:provider')
  @HttpCode(HttpStatus.OK)
  paymentWebhook(
    @Param('provider') provider: string,
    @Headers('x-crede-timestamp') timestamp: string | undefined,
    @Headers('x-crede-signature') signature: string | undefined,
    @Body() payload: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(payload));
    return this.webhooks.handlePaymentWebhook(provider, rawBody, timestamp, signature, payload);
  }

  @Public()
  @Post('marketplaces/:slug')
  @HttpCode(HttpStatus.OK)
  marketplaceWebhook(
    @Param('slug') slug: string,
    @Headers('x-crede-timestamp') timestamp: string | undefined,
    @Headers('x-crede-signature') signature: string | undefined,
    @Body() payload: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(payload));
    return this.webhooks.handleMarketplaceWebhook(slug, rawBody, timestamp, signature, payload);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [WebhooksController],
  providers: [WebhooksService],
})
export class WebhooksModule {}
