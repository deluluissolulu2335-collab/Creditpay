import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { loadEnv } from '../../config/env';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private ready = false;

  async onModuleInit(): Promise<void> {
    const env = loadEnv();
    if (!env.REDIS_ENABLED) {
      this.logger.log('Redis disabled (REDIS_ENABLED=false); operating with DB-backed consistency.');
      return;
    }
    this.client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 3000,
    });
    this.client.on('error', (err) => {
      this.ready = false;
      this.logger.warn(`Redis error (graceful degradation active): ${err.message}`);
    });
    this.client.on('ready', () => {
      this.ready = true;
      this.logger.log('Connected to Redis.');
    });
    try {
      await this.client.connect();
    } catch (err) {
      this.logger.warn(`Redis unavailable at startup: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }

  isEnabled(): boolean {
    return loadEnv().REDIS_ENABLED;
  }

  async isHealthy(): Promise<boolean> {
    if (!this.client) return !this.isEnabled();
    try {
      const pong = await this.client.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  async get(key: string): Promise<string | null> {
    if (!this.client || !this.ready) return null;
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  async setEx(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.client || !this.ready) return;
    try {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } catch {
      // Non-fatal: DB holds authoritative state.
    }
  }

  async del(key: string): Promise<void> {
    if (!this.client || !this.ready) return;
    try {
      await this.client.del(key);
    } catch {
      // Non-fatal.
    }
  }
}

@Global()
@Module({
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
