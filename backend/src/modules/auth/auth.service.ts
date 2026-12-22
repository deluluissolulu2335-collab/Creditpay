import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConsentType, RoleName, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import {
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  randomToken,
  sha256Hex,
  verifyTotpCode,
} from '../../common/utils/crypto.util';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  WaitlistDto,
} from './dto/auth.dto';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export interface IssuedAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  sessionId: string;
  user: {
    id: string;
    email: string;
    roles: RoleName[];
    status: UserStatus;
    emailVerified: boolean;
    mfaEnabled: boolean;
    mfaVerified: boolean;
    isDemo: boolean;
    profile: { firstName: string; lastName: string } | null;
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
  ) {}

  async register(dto: RegisterDto, meta: RequestMeta) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email already exists.',
      });
    }

    const env = loadEnv();
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const rawVerifyToken = randomToken(32);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        status: env.DEMO_MODE ? UserStatus.ACTIVE : UserStatus.PENDING_VERIFICATION,
        emailVerifiedAt: env.DEMO_MODE ? new Date() : null,
        isDemo: env.DEMO_MODE,
        profile: {
          create: {
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            phone: dto.phone?.trim() ?? null,
          },
        },
        roles: {
          create: [{ role: RoleName.CUSTOMER }],
        },
        privacySetting: { create: {} },
        rewardAccount: { create: { currency: env.DEFAULT_CURRENCY, isDemo: env.DEMO_MODE } },
        consents: {
          createMany: {
            data: [
              { type: ConsentType.TERMS_OF_SERVICE, version: '1.0', granted: true, ipAddress: meta.ipAddress ?? null },
              { type: ConsentType.PRIVACY_POLICY, version: '1.0', granted: true, ipAddress: meta.ipAddress ?? null },
            ],
          },
        },
        emailVerificationTokens: {
          create: {
            tokenHash: sha256Hex(rawVerifyToken),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        },
      },
      include: { profile: true, roles: true },
    });

    await this.prisma.securityEvent.create({
      data: {
        userId: user.id,
        eventType: 'USER_REGISTERED',
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'USER_REGISTERED',
      resource: 'User',
      resourceId: user.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        status: user.status,
        roles: user.roles.map((r) => r.role),
        emailVerified: Boolean(user.emailVerifiedAt),
        isDemo: user.isDemo,
        profile: user.profile
          ? { firstName: user.profile.firstName, lastName: user.profile.lastName }
          : null,
      },
      // Returned strictly in non-production/demo mode to allow automated testing without SMTP.
      verificationTokenPreview: env.NODE_ENV !== 'production' ? rawVerifyToken : undefined,
    };
  }

  async verifyEmail(token: string) {
    const tokenHash = sha256Hex(token);
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException({
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'Verification link is invalid or has expired.',
      });
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: {
          emailVerifiedAt: new Date(),
          status:
            record.user.status === UserStatus.PENDING_VERIFICATION
              ? UserStatus.ACTIVE
              : record.user.status,
        },
      }),
    ]);

    return { verified: true };
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<IssuedAuthTokens> {
    const env = loadEnv();
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: true, profile: true, mfaConfiguration: true },
    });

    if (!user || user.deletedAt) {
      await this.prisma.securityEvent.create({
        data: {
          eventType: 'LOGIN_FAILED_UNKNOWN_USER',
          severity: 'WARN',
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { email },
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Your account is currently suspended. Contact support.',
      });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account temporarily locked due to repeated failed sign-in attempts.',
      });
    }

    const passwordValid = await argon2.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= env.LOGIN_MAX_ATTEMPTS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + env.LOGIN_LOCKOUT_MINUTES * 60 * 1000)
            : null,
        },
      });
      await this.prisma.securityEvent.create({
        data: {
          userId: user.id,
          eventType: shouldLock ? 'ACCOUNT_LOCKED_BRUTE_FORCE' : 'LOGIN_FAILED',
          severity: shouldLock ? 'HIGH' : 'WARN',
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    let mfaVerified = false;
    const mfaEnabled = Boolean(user.mfaConfiguration?.enabled);
    if (mfaEnabled) {
      if (!dto.mfaCode) {
        throw new UnauthorizedException({
          code: 'MFA_CODE_REQUIRED',
          message: 'Please provide your 6-digit authenticator code.',
        });
      }
      const secret = decryptSecret(user.mfaConfiguration!.secretEncrypted, env.ENCRYPTION_KEY_HEX);
      if (!verifyTotpCode(secret, dto.mfaCode)) {
        await this.prisma.securityEvent.create({
          data: {
            userId: user.id,
            eventType: 'MFA_FAILED',
            severity: 'WARN',
            ipAddress: meta.ipAddress ?? null,
          },
        });
        throw new UnauthorizedException({
          code: 'INVALID_MFA_CODE',
          message: 'Invalid authenticator code.',
        });
      }
      mfaVerified = true;
    }

    // Reset lockout counters on successful sign-in
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    // Upsert device record when fingerprint is supplied
    let deviceId: string | undefined;
    if (dto.deviceFingerprint) {
      const device = await this.prisma.userDevice.upsert({
        where: { userId_fingerprint: { userId: user.id, fingerprint: dto.deviceFingerprint } },
        update: { lastSeenAt: new Date(), lastIp: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null },
        create: {
          userId: user.id,
          fingerprint: dto.deviceFingerprint,
          lastIp: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      deviceId = device.id;
    }

    const sessionExpiry = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        deviceId: deviceId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        mfaVerified,
        expiresAt: sessionExpiry,
      },
    });

    const rawRefresh = randomToken(48);
    const familyId = randomUUID();
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        sessionId: session.id,
        familyId,
        tokenHash: sha256Hex(rawRefresh),
        expiresAt: sessionExpiry,
      },
    });

    const roles = user.roles.map((r) => r.role);
    const accessToken = await this.signAccessToken(user.id, user.email, roles, session.id, mfaVerified, user.isDemo);

    await this.prisma.securityEvent.create({
      data: {
        userId: user.id,
        eventType: 'LOGIN_SUCCESS',
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
      sessionId: session.id,
      user: {
        id: user.id,
        email: user.email,
        roles,
        status: user.status,
        emailVerified: Boolean(user.emailVerifiedAt),
        mfaEnabled,
        mfaVerified,
        isDemo: user.isDemo,
        profile: user.profile
          ? { firstName: user.profile.firstName, lastName: user.profile.lastName }
          : null,
      },
    };
  }

  /**
   * Refresh-token rotation with replay/reuse detection revoking the entire token family.
   */
  async rotateRefreshToken(rawToken: string | undefined, meta: RequestMeta): Promise<IssuedAuthTokens> {
    if (!rawToken) {
      throw new UnauthorizedException({
        code: 'MISSING_REFRESH_TOKEN',
        message: 'Refresh token is required.',
      });
    }

    const env = loadEnv();
    const tokenHash = sha256Hex(rawToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: true,
        user: { include: { roles: true, profile: true, mfaConfiguration: true } },
      },
    });

    if (!existing) {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token.' });
    }

    // Reuse detection: if already revoked, revoke entire family immediately!
    if (existing.revokedAt) {
      await this.prisma.$transaction([
        this.prisma.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
        this.prisma.userSession.update({
          where: { id: existing.sessionId },
          data: { revokedAt: new Date() },
        }),
        this.prisma.securityEvent.create({
          data: {
            userId: existing.userId,
            eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
            severity: 'HIGH',
            ipAddress: meta.ipAddress ?? null,
          },
        }),
      ]);
      throw new UnauthorizedException({
        code: 'TOKEN_REUSE_DETECTED',
        message: 'Refresh token reuse detected. Session revoked for your protection.',
      });
    }

    if (existing.expiresAt < new Date() || existing.session.revokedAt) {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Session expired. Please sign in again.',
      });
    }

    const nextRaw = randomToken(48);
    const nextHash = sha256Hex(nextRaw);
    const nextExpiry = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedBy: nextHash },
      }),
      this.prisma.refreshToken.create({
        data: {
          userId: existing.userId,
          sessionId: existing.sessionId,
          familyId: existing.familyId,
          tokenHash: nextHash,
          expiresAt: nextExpiry,
        },
      }),
      this.prisma.userSession.update({
        where: { id: existing.sessionId },
        data: { lastActiveAt: new Date(), expiresAt: nextExpiry },
      }),
    ]);

    const roles = existing.user.roles.map((r) => r.role);
    const accessToken = await this.signAccessToken(
      existing.userId,
      existing.user.email,
      roles,
      existing.sessionId,
      existing.session.mfaVerified,
      existing.user.isDemo,
    );

    return {
      accessToken,
      refreshToken: nextRaw,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
      sessionId: existing.sessionId,
      user: {
        id: existing.user.id,
        email: existing.user.email,
        roles,
        status: existing.user.status,
        emailVerified: Boolean(existing.user.emailVerifiedAt),
        mfaEnabled: Boolean(existing.user.mfaConfiguration?.enabled),
        mfaVerified: existing.session.mfaVerified,
        isDemo: existing.user.isDemo,
        profile: existing.user.profile
          ? { firstName: existing.user.profile.firstName, lastName: existing.user.profile.lastName }
          : null,
      },
    };
  }

  async logoutSession(userId: string, sessionId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  async logoutAllSessions(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  async requestPasswordReset(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Always return generic success to prevent user enumeration.
    if (!user) return { sent: true };

    const raw = randomToken(32);
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(raw),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return {
      sent: true,
      resetTokenPreview: loadEnv().NODE_ENV !== 'production' ? raw : undefined,
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256Hex(dto.token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Password reset token is invalid or expired.',
      });
    }

    const passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { reset: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'User not found.' });
    const ok = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
    }
    const passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.logoutAllSessions(userId);
    return { changed: true };
  }

  async setupMfa(userId: string, email: string) {
    const secret = generateTotpSecret();
    const secretEncrypted = encryptSecret(secret, loadEnv().ENCRYPTION_KEY_HEX);
    const recoveryCodes = Array.from({ length: 6 }, () => randomToken(6));
    const recoveryHashes = recoveryCodes.map((c) => sha256Hex(c));

    await this.prisma.mFAConfiguration.upsert({
      where: { userId },
      update: { secretEncrypted, recoveryHashes, enabled: false, verifiedAt: null },
      create: { userId, secretEncrypted, recoveryHashes, enabled: false },
    });

    return {
      secret,
      otpauthUrl: `otpauth://totp/CRED%C3%89:${encodeURIComponent(email)}?secret=${secret}&issuer=CRED%C3%89`,
      recoveryCodes,
    };
  }

  async enableMfa(userId: string, sessionId: string, code: string) {
    const cfg = await this.prisma.mFAConfiguration.findUnique({ where: { userId } });
    if (!cfg) {
      throw new BadRequestException({ code: 'MFA_NOT_INITIALIZED', message: 'Initialize MFA setup first.' });
    }
    const secret = decryptSecret(cfg.secretEncrypted, loadEnv().ENCRYPTION_KEY_HEX);
    if (!verifyTotpCode(secret, code)) {
      throw new BadRequestException({ code: 'INVALID_MFA_CODE', message: 'Invalid authenticator code.' });
    }

    await this.prisma.$transaction([
      this.prisma.mFAConfiguration.update({
        where: { userId },
        data: { enabled: true, verifiedAt: new Date() },
      }),
      this.prisma.userSession.update({
        where: { id: sessionId },
        data: { mfaVerified: true },
      }),
    ]);

    return { enabled: true };
  }

  async joinWaitlist(dto: WaitlistDto) {
    const email = dto.email.trim().toLowerCase();
    const entry = await this.prisma.waitlistEntry.upsert({
      where: { email },
      update: {},
      create: { email, source: dto.source ?? 'landing' },
    });
    return {
      registered: true,
      email: entry.email,
      message: 'Added to the CREDÉ early-access list.',
    };
  }

  private async signAccessToken(
    userId: string,
    email: string,
    roles: RoleName[],
    sessionId: string,
    mfaVerified: boolean,
    isDemo: boolean,
  ): Promise<string> {
    const env = loadEnv();
    return this.jwtService.signAsync(
      { sub: userId, email, roles, sid: sessionId, mfa: mfaVerified, demo: isDemo },
      { secret: env.JWT_ACCESS_SECRET, expiresIn: env.JWT_ACCESS_TTL_SECONDS },
    );
  }
}
