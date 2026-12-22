import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    // Non-blocking connect so the API binds port 4000 instantly even if DB is still warming up.
    void this.$connect()
      .then(() => {
        this.logger.log('Connected to PostgreSQL via Prisma.');
      })
      .catch((err) => {
        this.logger.warn(
          `PostgreSQL not reachable yet (${err instanceof Error ? err.message.split('\n')[0] : String(err)}). Readiness probe reports degraded until reachable.`,
        );
      });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
