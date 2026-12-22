import { Controller, Get, HttpCode, HttpStatus, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/auth.decorators';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  @HttpCode(HttpStatus.OK)
  liveness() {
    const env = loadEnv();
    return {
      status: 'ok',
      service: 'crede-backend',
      demoMode: env.DEMO_MODE,
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async readiness() {
    const [dbOk, redisOk] = await Promise.all([
      this.prisma.isHealthy(),
      this.redis.isHealthy(),
    ]);
    const payload = {
      status: dbOk ? 'ready' : 'degraded',
      checks: {
        database: dbOk ? 'up' : 'down',
        redis: this.redis.isEnabled() ? (redisOk ? 'up' : 'down') : 'disabled',
      },
      timestamp: new Date().toISOString(),
    };
    if (!dbOk) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_NOT_READY',
        message: 'Database connectivity check failed.',
      });
    }
    return payload;
  }
}

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
