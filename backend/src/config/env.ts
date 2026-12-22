import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_NAME: z.string().default('CREDÉ'),
  DEMO_MODE: z
    .string()
    .default('true')
    .transform((v) => v.toLowerCase() === 'true'),
  API_PREFIX: z.string().default('api/v1'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:5500,http://127.0.0.1:5500'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  JWT_ACCESS_SECRET: z.string().min(24, 'JWT_ACCESS_SECRET must be at least 24 chars'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional(),
  ENCRYPTION_KEY_HEX: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY_HEX must be 64 hex characters (32 bytes)'),
  WEBHOOK_SECRET_SIMULATED: z.string().min(12),
  WEBHOOK_SECRET_MARKETPLACE_DEMO: z.string().min(12),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(5).default(100),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  DEFAULT_REWARD_TOTAL_BPS: z.coerce.number().int().min(0).max(1000).default(50),
  DEFAULT_REWARD_PLATFORM_BPS: z.coerce.number().int().min(0).max(1000).default(20),
  DEFAULT_REWARD_PARTICIPANT_BPS: z.coerce.number().int().min(0).max(1000).default(30),
  DEFAULT_CURRENCY: z.string().length(3).default('INR'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function loadEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && env.DEMO_MODE) {
    throw new Error('DEMO_MODE must be false in production.');
  }
  if (env.DEFAULT_REWARD_PLATFORM_BPS + env.DEFAULT_REWARD_PARTICIPANT_BPS !== env.DEFAULT_REWARD_TOTAL_BPS) {
    throw new Error('Default reward platform + participant BPS must equal total BPS.');
  }
  cachedEnv = env;
  return env;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
