import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MarketplaceIntegrationStatus } from '@prisma/client';
import { IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { AuthenticatedUser, CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { generateReference } from '../../common/utils/crypto.util';
import { parseMinorUnits, serializeMoney } from '../../common/utils/money.util';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { OrdersModule, OrdersService } from '../orders/orders.module';
import { PaymentsModule } from '../payments/payments.module';
import { PaymentsService } from '../payments/payments.service';

export class CreateCheckoutSessionDto {
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string in minor units.' })
  amountMinor!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsString()
  @MaxLength(128)
  idempotencyKey!: string;

  @IsOptional()
  @IsUUID()
  productId?: string;
}

/**
 * Common provider contract for extensible marketplace adapters.
 */
export interface MarketplaceProvider {
  readonly slug: string;
  getIntegrationStatus(): MarketplaceIntegrationStatus;
  supportsCheckout(): boolean;
}

const PLATFORM_CATEGORIES: Record<string, string> = {
  amazon: 'shopping',
  flipkart: 'shopping',
  myntra: 'fashion',
  ajio: 'fashion',
  meesho: 'shopping',
  nykaa: 'fashion',
  'tata-cliq': 'electronics',
  croma: 'electronics',
  'reliance-digital': 'electronics',
};

const CATALOG_FALLBACK = [
  { id: 'amazon', slug: 'amazon', name: 'Amazon', category: 'shopping', description: 'Electronics, essentials & everyday picks.', logoRef: 'https://cdn.simpleicons.org/amazon/110F25', browseUrl: 'https://www.amazon.in', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'flipkart', slug: 'flipkart', name: 'Flipkart', category: 'shopping', description: 'Mobiles, TVs, appliances & fashion.', logoRef: 'https://cdn.simpleicons.org/flipkart/2874F0', browseUrl: 'https://www.flipkart.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'myntra', slug: 'myntra', name: 'Myntra', category: 'fashion', description: 'Fashion, footwear & lifestyle brands.', logoRef: 'https://cdn.simpleicons.org/myntra/FF3F6C', browseUrl: 'https://www.myntra.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'ajio', slug: 'ajio', name: 'Ajio', category: 'fashion', description: 'Contemporary apparel & sneaker edits.', logoRef: 'https://cdn.simpleicons.org/relianceindustries/2C4152', browseUrl: 'https://www.ajio.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'meesho', slug: 'meesho', name: 'Meesho', category: 'shopping', description: 'Value-led home, kitchen & daily finds.', logoRef: 'https://cdn.simpleicons.org/meesho/EA4C89', browseUrl: 'https://www.meesho.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'nykaa', slug: 'nykaa', name: 'Nykaa', category: 'fashion', description: 'Beauty, skincare & wellness essentials.', logoRef: 'https://cdn.simpleicons.org/nykaa/FC2779', browseUrl: 'https://www.nykaa.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'tata-cliq', slug: 'tata-cliq', name: 'Tata CLiQ', category: 'electronics', description: 'Tech, watches & curated lifestyle.', logoRef: 'https://cdn.simpleicons.org/tata/1E2A78', browseUrl: 'https://www.tatacliq.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'croma', slug: 'croma', name: 'Croma', category: 'electronics', description: 'Laptops, smart TVs, audio & gadgets.', logoRef: 'https://cdn.simpleicons.org/croma/00E9BF', browseUrl: 'https://www.croma.com', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
  { id: 'reliance-digital', slug: 'reliance-digital', name: 'Reliance Digital', category: 'electronics', description: 'Personal tech & home entertainment.', logoRef: 'https://cdn.simpleicons.org/relianceindustries/003399', browseUrl: 'https://www.reliancedigital.in', integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED, supportedFeatures: ['EXTERNAL_LINK'], checkoutAvailable: false, isDemo: true },
];

@Injectable()
export class MarketplacesService {
  private listCache: { expiresAt: number; data: ReturnType<MarketplacesService['serializeMarketplace']>[] } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  async list() {
    if (this.listCache && this.listCache.expiresAt > Date.now()) {
      return this.listCache.data;
    }
    try {
      const items = await this.prisma.marketplace.findMany({ orderBy: { name: 'asc' } });
      if (items.length > 0) {
        const serialized = items.map((m) => this.serializeMarketplace(m));
        this.listCache = { expiresAt: Date.now() + 30_000, data: serialized };
        return serialized;
      }
    } catch {
      // Smooth fallback to verified HTTPS directory when DB is offline.
    }
    return CATALOG_FALLBACK;
  }

  async findByIdOrSlug(idOrSlug: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    const mp = await this.prisma.marketplace.findFirst({
      where: isUuid ? { id: idOrSlug } : { slug: idOrSlug.toLowerCase() },
      include: { integrations: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!mp) {
      throw new NotFoundException({ code: 'MARKETPLACE_NOT_FOUND', message: 'Marketplace not found.' });
    }
    return mp;
  }

  async getDetails(idOrSlug: string) {
    const mp = await this.findByIdOrSlug(idOrSlug);
    return this.serializeMarketplace(mp);
  }

  async getStatus(idOrSlug: string) {
    const mp = await this.findByIdOrSlug(idOrSlug);
    const latest = mp.integrations[0];
    return {
      marketplaceId: mp.id,
      slug: mp.slug,
      name: mp.name,
      integrationStatus: mp.integrationStatus,
      checkoutAvailable: mp.checkoutAvailable,
      version: latest?.version ?? '1.0.0',
      lastHealthCheckAt: latest?.lastHealthCheckAt?.toISOString() ?? null,
      lastHealthStatus: latest?.lastHealthStatus ?? 'NOT_CONNECTED',
      notice:
        mp.integrationStatus === MarketplaceIntegrationStatus.NOT_CONNECTED
          ? 'This partner is listed for discovery only. No official checkout integration is connected.'
          : mp.integrationStatus === MarketplaceIntegrationStatus.SIMULATED
            ? 'Simulated sandbox integration active for demonstration only.'
            : 'Partner integration status reported from backend configuration.',
    };
  }

  async getProducts(idOrSlug: string) {
    const mp = await this.findByIdOrSlug(idOrSlug);
    const products = await this.prisma.marketplaceProductReference.findMany({
      where: { marketplaceId: mp.id },
      orderBy: { title: 'asc' },
    });
    return products.map((p) => ({
      id: p.id,
      externalId: p.externalId,
      title: p.title,
      category: p.category,
      description: p.description,
      price: serializeMoney(p.priceMinor, p.currency),
      imageUrl: p.imageUrl,
      productUrl: p.productUrl,
      isDemo: p.isDemo,
    }));
  }

  async getProductDetails(idOrSlug: string, productId: string) {
    const mp = await this.findByIdOrSlug(idOrSlug);
    const p = await this.prisma.marketplaceProductReference.findFirst({
      where: { marketplaceId: mp.id, id: productId },
    });
    if (!p) throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    return {
      id: p.id,
      externalId: p.externalId,
      title: p.title,
      category: p.category,
      description: p.description,
      price: serializeMoney(p.priceMinor, p.currency),
      imageUrl: p.imageUrl,
      productUrl: p.productUrl,
      isDemo: p.isDemo,
    };
  }

  async createCheckoutSession(userId: string, idOrSlug: string, dto: CreateCheckoutSessionDto) {
    const existing = await this.prisma.marketplaceCheckoutSession.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) {
      return {
        id: existing.id,
        reference: existing.reference,
        status: existing.status,
        redirectUrl: existing.redirectUrl,
        orderId: existing.orderId,
        amount: serializeMoney(existing.amountMinor, existing.currency),
        isDemo: existing.isDemo,
      };
    }

    const mp = await this.findByIdOrSlug(idOrSlug);
    if (!mp.checkoutAvailable || mp.integrationStatus === MarketplaceIntegrationStatus.NOT_CONNECTED) {
      throw new BadRequestException({
        code: 'MARKETPLACE_NOT_CONNECTED',
        message: `${mp.name} does not currently have an active checkout integration.`,
      });
    }

    const amountMinor = parseMinorUnits(dto.amountMinor);
    const currency = (dto.currency ?? 'INR').toUpperCase();

    const order = await this.orders.createOrder({
      userId,
      marketplaceId: mp.id,
      amountMinor,
      currency,
      isDemo: mp.isDemo,
      metadata: dto.productId ? { productId: dto.productId } : undefined,
    });

    const payment = await this.payments.createIntent(userId, {
      amountMinor: amountMinor.toString(),
      currency,
      idempotencyKey: `chk_${dto.idempotencyKey}`,
      orderId: order.id,
      description: `${mp.name} checkout (${order.reference})`,
    });

    const session = await this.prisma.marketplaceCheckoutSession.create({
      data: {
        reference: generateReference('CHK'),
        idempotencyKey: dto.idempotencyKey,
        userId,
        marketplaceId: mp.id,
        orderId: order.id,
        amountMinor,
        currency,
        redirectUrl: payment.checkoutUrl ?? null,
        status: 'CREATED',
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        isDemo: mp.isDemo,
      },
    });

    return {
      id: session.id,
      reference: session.reference,
      marketplace: { id: mp.id, slug: mp.slug, name: mp.name },
      orderId: order.id,
      orderReference: order.reference,
      paymentIntent: payment,
      redirectUrl: session.redirectUrl,
      amount: serializeMoney(amountMinor, currency),
      expiresAt: session.expiresAt.toISOString(),
      isDemo: session.isDemo,
    };
  }

  async recordOutboundClick(idOrSlug: string) {
    const slug = idOrSlug.toLowerCase();
    try {
      const mp = await this.findByIdOrSlug(slug);
      const dest = mp.browseUrl;
      if (!dest || !/^https:\/\//i.test(dest)) {
        throw new BadRequestException({
          code: 'INVALID_DESTINATION_URL',
          message: `Destination URL for ${mp.name} is not configured or not HTTPS.`,
        });
      }
      await this.prisma.outboundClickEvent.create({
        data: { marketplaceId: mp.id, destination: dest, consentedUser: false },
      });
      return {
        slug: mp.slug,
        name: mp.name,
        destinationUrl: dest,
        integrationStatus: mp.integrationStatus,
        validated: true,
      };
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      const fallback = CATALOG_FALLBACK.find((p) => p.slug === slug);
      if (!fallback) {
        throw new NotFoundException({ code: 'MARKETPLACE_NOT_FOUND', message: 'Marketplace not found.' });
      }
      return {
        slug: fallback.slug,
        name: fallback.name,
        destinationUrl: fallback.browseUrl,
        integrationStatus: fallback.integrationStatus,
        validated: true,
      };
    }
  }

  private serializeMarketplace(m: any) {
    return {
      id: m.id,
      slug: m.slug,
      name: m.name,
      category: PLATFORM_CATEGORIES[m.slug] ?? 'shopping',
      description: m.description,
      logoRef: m.logoRef,
      browseUrl: m.browseUrl,
      integrationStatus: m.integrationStatus,
      supportedFeatures: m.supportedFeatures,
      checkoutAvailable: m.checkoutAvailable,
      isDemo: m.isDemo,
    };
  }
}

@ApiTags('marketplaces')
@Controller('marketplaces')
export class MarketplacesController {
  constructor(
    private readonly marketplaces: MarketplacesService,
    private readonly orders: OrdersService,
  ) {}

  @Public()
  @Get()
  list() {
    return this.marketplaces.list();
  }

  // Static '/orders' routes MUST be declared before ':id'
  @ApiBearerAuth()
  @Get('orders')
  listOrders(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationDto) {
    return this.orders.listForUser(user.id, query.page, query.limit);
  }

  @ApiBearerAuth()
  @Get('orders/:id')
  getOrder(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getForUser(user.id, id);
  }

  @Public()
  @Get(':id')
  getDetails(@Param('id') id: string) {
    return this.marketplaces.getDetails(id);
  }

  @Public()
  @Post(':id/click')
  recordClick(@Param('id') id: string) {
    return this.marketplaces.recordOutboundClick(id);
  }

  @Public()
  @Get(':id/status')
  getStatus(@Param('id') id: string) {
    return this.marketplaces.getStatus(id);
  }

  @Public()
  @Get(':id/products')
  getProducts(@Param('id') id: string) {
    return this.marketplaces.getProducts(id);
  }

  @Public()
  @Get(':id/products/:productId')
  getProduct(@Param('id') id: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.marketplaces.getProductDetails(id, productId);
  }

  @ApiBearerAuth()
  @Post(':id/checkout-session')
  async createCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateCheckoutSessionDto,
  ) {
    return withMessage(
      await this.marketplaces.createCheckoutSession(user.id, id, dto),
      'Checkout session created.',
    );
  }
}

@Module({
  imports: [OrdersModule, PaymentsModule],
  controllers: [MarketplacesController],
  providers: [MarketplacesService],
  exports: [MarketplacesService],
})
export class MarketplacesModule {}
