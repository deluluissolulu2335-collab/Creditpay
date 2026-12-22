import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserStatus } from '@prisma/client';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/auth.decorators';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';

class UpdatePrivacySettingsDto {
  @IsOptional() @IsBoolean() marketingEmails?: boolean;
  @IsOptional() @IsBoolean() analyticsOptIn?: boolean;
  @IsOptional() @IsBoolean() personalizedOffers?: boolean;
  @IsOptional() @IsBoolean() loginAlerts?: boolean;
}

class AccountDeletionDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getSettings(userId: string) {
    return this.prisma.privacySetting.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
  }

  async updateSettings(userId: string, dto: UpdatePrivacySettingsDto) {
    const updated = await this.prisma.privacySetting.upsert({
      where: { userId },
      update: {
        ...(dto.marketingEmails !== undefined ? { marketingEmails: dto.marketingEmails } : {}),
        ...(dto.analyticsOptIn !== undefined ? { analyticsOptIn: dto.analyticsOptIn } : {}),
        ...(dto.personalizedOffers !== undefined ? { personalizedOffers: dto.personalizedOffers } : {}),
        ...(dto.loginAlerts !== undefined ? { loginAlerts: dto.loginAlerts } : {}),
      },
      create: { userId, ...dto },
    });
    await this.audit.log({
      actorId: userId,
      action: 'PRIVACY_SETTINGS_UPDATED',
      resource: 'PrivacySetting',
      resourceId: updated.id,
    });
    return updated;
  }

  async getActiveSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        mfaVerified: true,
        lastActiveAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
  }

  async revokeSession(userId: string, sessionId: string) {
    const res = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Active session not found.' });
    }
    await this.prisma.refreshToken.updateMany({
      where: { sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: true };
  }

  async getLoginHistory(userId: string) {
    return this.prisma.securityEvent.findMany({
      where: {
        userId,
        eventType: { in: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'MFA_FAILED', 'ACCOUNT_LOCKED_BRUTE_FORCE'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getConsents(userId: string) {
    return this.prisma.userConsent.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async requestDataExport(userId: string) {
    const req = await this.prisma.dataExportRequest.create({
      data: { userId, status: 'PENDING' },
    });
    await this.audit.log({
      actorId: userId,
      action: 'DATA_EXPORT_REQUESTED',
      resource: 'DataExportRequest',
      resourceId: req.id,
    });
    return req;
  }

  async requestAccountDeletion(userId: string, dto: AccountDeletionDto) {
    const req = await this.prisma.$transaction(async (tx) => {
      const created = await tx.accountDeletionRequest.create({
        data: { userId, reason: dto.reason ?? null, status: 'PENDING_REVIEW' },
      });
      await tx.user.update({
        where: { id: userId },
        data: { status: UserStatus.DELETION_REQUESTED },
      });
      return created;
    });
    await this.audit.log({
      actorId: userId,
      action: 'ACCOUNT_DELETION_REQUESTED',
      resource: 'AccountDeletionRequest',
      resourceId: req.id,
    });
    return req;
  }
}

@ApiTags('privacy')
@ApiBearerAuth()
@Controller('privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('settings')
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getSettings(user.id);
  }

  @Patch('settings')
  async updateSettings(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdatePrivacySettingsDto) {
    return withMessage(await this.privacy.updateSettings(user.id, dto), 'Privacy settings updated.');
  }

  @Get('active-sessions')
  getSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getActiveSessions(user.id, user.sessionId);
  }

  @Delete('active-sessions/:id')
  async revokeSession(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return withMessage(await this.privacy.revokeSession(user.id, id), 'Session revoked.');
  }

  @Get('login-history')
  getLoginHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getLoginHistory(user.id);
  }

  @Get('consents')
  getConsents(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.getConsents(user.id);
  }

  @Post('data-export')
  async requestDataExport(@CurrentUser() user: AuthenticatedUser) {
    return withMessage(await this.privacy.requestDataExport(user.id), 'Data export request submitted.');
  }

  @Post('account-deletion-request')
  async requestDeletion(@CurrentUser() user: AuthenticatedUser, @Body() dto: AccountDeletionDto) {
    return withMessage(
      await this.privacy.requestAccountDeletion(user.id, dto),
      'Account deletion request recorded for compliance review.',
    );
  }
}

@Module({
  controllers: [PrivacyController],
  providers: [PrivacyService],
  exports: [PrivacyService],
})
export class PrivacyModule {}
