import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard, MfaGuard, RolesGuard } from './common/guards/auth.guards';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { RejectRawCardDataMiddleware } from './common/middleware/reject-raw-card-data.middleware';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { loadEnv } from './config/env';
import { HealthModule } from './infrastructure/health/health.module';
import { PrismaModule } from './infrastructure/prisma/prisma.service';
import { RedisModule } from './infrastructure/redis/redis.service';
import { AdminModule } from './modules/admin/admin.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { FraudModule } from './modules/fraud/fraud.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { MarketplacesModule } from './modules/marketplaces/marketplaces.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { RewardsModule } from './modules/rewards/rewards.module';
import { SupportModule } from './modules/support/support.module';
import { UsersModule } from './modules/users/users.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      useFactory: () => {
        const env = loadEnv();
        return [
          {
            ttl: env.RATE_LIMIT_TTL_MS,
            limit: env.RATE_LIMIT_MAX,
          },
        ];
      },
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    HealthModule,
    AuthModule,
    UsersModule,
    LedgerModule,
    NotificationsModule,
    FraudModule,
    OrdersModule,
    RewardsModule,
    PaymentsModule,
    WebhooksModule,
    MarketplacesModule,
    PrivacyModule,
    DashboardModule,
    AdminModule,
    SupportModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: MfaGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware, RejectRawCardDataMiddleware).forRoutes('*');
  }
}
