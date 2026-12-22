import { BadRequestException, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleName } from '@prisma/client';
import { Request, Response } from 'express';
import { MfaGuard, RolesGuard } from '../common/guards/auth.guards';
import { RejectRawCardDataMiddleware } from '../common/middleware/reject-raw-card-data.middleware';
import { loadEnv, resetEnvCache } from '../config/env';

function mockContext(user?: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('Security Middleware, Guards & Config Fail-Fast', () => {
  describe('RejectRawCardDataMiddleware', () => {
    const mw = new RejectRawCardDataMiddleware();
    const next = jest.fn();

    beforeEach(() => next.mockClear());

    it('rejects top-level and nested raw card fields (cardNumber, cvv, pan, track2)', () => {
      for (const body of [
        { cardNumber: '4111111111111111' },
        { meta: { cvv: '123' } },
        { items: [{ pan: '4111' }] },
        { track2: 'dummy' },
      ]) {
        expect(() => mw.use({ body } as Request, {} as Response, next)).toThrow(BadRequestException);
      }
      expect(next).not.toHaveBeenCalled();
    });

    it('allows tokenized provider references', () => {
      const body = { providerMethodRef: 'tok_sim_abc', brand: 'VISA', last4: '4242' };
      expect(() => mw.use({ body } as Request, {} as Response, next)).not.toThrow();
      expect(next).toHaveBeenCalledTimes(1);
    });
  });

  describe('RolesGuard & MfaGuard', () => {
    it('blocks CUSTOMER from ADMIN endpoints', () => {
      const reflector = { getAllAndOverride: () => [RoleName.ADMIN] } as unknown as Reflector;
      const guard = new RolesGuard(reflector);
      expect(() => guard.canActivate(mockContext({ roles: [RoleName.CUSTOMER] }))).toThrow(ForbiddenException);
      expect(guard.canActivate(mockContext({ roles: [RoleName.ADMIN] }))).toBe(true);
    });

    it('blocks unauthenticated requests when roles are required', () => {
      const reflector = { getAllAndOverride: () => [RoleName.CUSTOMER] } as unknown as Reflector;
      const guard = new RolesGuard(reflector);
      expect(() => guard.canActivate(mockContext(undefined))).toThrow(UnauthorizedException);
    });

    it('requires MFA verification for sensitive operations outside DEMO_MODE', () => {
      const prevEnv = { ...process.env };
      process.env.NODE_ENV = 'staging';
      process.env.DEMO_MODE = 'false';
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
      process.env.JWT_ACCESS_SECRET = '123456789012345678901234567890';
      process.env.ENCRYPTION_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      process.env.WEBHOOK_SECRET_SIMULATED = 'webhook_secret_123456';
      process.env.WEBHOOK_SECRET_MARKETPLACE_DEMO = 'mp_webhook_secret_123456';
      resetEnvCache();

      try {
        const reflector = { getAllAndOverride: () => true } as unknown as Reflector;
        const guard = new MfaGuard(reflector);
        expect(() => guard.canActivate(mockContext({ mfaVerified: false, isDemo: false }))).toThrow(ForbiddenException);
        expect(guard.canActivate(mockContext({ mfaVerified: true, isDemo: false }))).toBe(true);
      } finally {
        process.env = prevEnv;
        resetEnvCache();
      }
    });
  });

  describe('Environment fail-fast validation', () => {
    const baseEnv = {
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_ACCESS_SECRET: '123456789012345678901234567890',
      ENCRYPTION_KEY_HEX: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      WEBHOOK_SECRET_SIMULATED: 'webhook_secret_123456',
      WEBHOOK_SECRET_MARKETPLACE_DEMO: 'mp_webhook_secret_123456',
      DEFAULT_REWARD_TOTAL_BPS: '50',
      DEFAULT_REWARD_PLATFORM_BPS: '20',
      DEFAULT_REWARD_PARTICIPANT_BPS: '30',
    };

    it('rejects DEMO_MODE=true in production', () => {
      const prevEnv = { ...process.env };
      process.env = { ...prevEnv, ...baseEnv, NODE_ENV: 'production', DEMO_MODE: 'true' };
      resetEnvCache();
      try {
        expect(() => loadEnv()).toThrow('DEMO_MODE must be false in production.');
      } finally {
        process.env = prevEnv;
        resetEnvCache();
      }
    });

    it('rejects mismatched reward basis points', () => {
      const prevEnv = { ...process.env };
      process.env = {
        ...prevEnv,
        ...baseEnv,
        NODE_ENV: 'development',
        DEMO_MODE: 'true',
        DEFAULT_REWARD_TOTAL_BPS: '50',
        DEFAULT_REWARD_PLATFORM_BPS: '10',
        DEFAULT_REWARD_PARTICIPANT_BPS: '30',
      };
      resetEnvCache();
      try {
        expect(() => loadEnv()).toThrow('platform + participant BPS');
      } finally {
        process.env = prevEnv;
        resetEnvCache();
      }
    });
  });
});
