import { Body, Controller, Get, Injectable, Module, NotFoundException, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VerificationStatus } from '@prisma/client';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/auth.decorators';
import { sha256Hex } from '../../common/utils/crypto.util';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';

class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) lastName?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(40) timezone?: string;
}

class SubmitKycDto {
  @IsString() @MaxLength(32) documentType!: string;
  @IsString() @MaxLength(255) documentObjectKey!: string;
  @IsOptional() @IsString() @MaxLength(64) storageProvider?: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        roles: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
        mfaConfiguration: { select: { enabled: true } },
      },
    });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    return {
      id: user.id,
      email: user.email,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      mfaEnabled: Boolean(user.mfaConfiguration?.enabled),
      roles: user.roles.map((r) => r.role),
      verificationStatus: user.identityVerifications[0]?.status ?? VerificationStatus.NOT_STARTED,
      isDemo: user.isDemo,
      profile: user.profile,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const profile = await this.prisma.userProfile.update({
      where: { userId },
      data: {
        ...(dto.firstName ? { firstName: dto.firstName.trim() } : {}),
        ...(dto.lastName ? { lastName: dto.lastName.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone?.trim() ?? null } : {}),
        ...(dto.timezone ? { timezone: dto.timezone } : {}),
      },
    });
    await this.audit.log({ actorId: userId, action: 'PROFILE_UPDATED', resource: 'UserProfile', resourceId: profile.id });
    return profile;
  }

  async submitIdentityVerification(userId: string, dto: SubmitKycDto) {
    const isDemo = loadEnv().DEMO_MODE;
    const verification = await this.prisma.identityVerification.create({
      data: {
        userId,
        level: isDemo ? 'DEMO_BASIC' : 'STANDARD',
        status: isDemo ? VerificationStatus.VERIFIED : VerificationStatus.PENDING,
        providerRef: `kyc_${Date.now().toString(36)}`,
        reviewedAt: isDemo ? new Date() : null,
        isDemo,
        documents: {
          create: {
            documentType: dto.documentType,
            storageProvider: dto.storageProvider ?? 'encrypted-vault',
            objectKey: dto.documentObjectKey,
            checksumSha256: sha256Hex(dto.documentObjectKey),
          },
        },
      },
      include: { documents: { select: { id: true, documentType: true, createdAt: true } } },
    });
    await this.audit.log({
      actorId: userId,
      action: 'KYC_SUBMITTED',
      resource: 'IdentityVerification',
      resourceId: verification.id,
      metadata: { status: verification.status, isDemo },
    });
    return verification;
  }

  async getIdentityStatus(userId: string) {
    const latest = await this.prisma.identityVerification.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { documents: { select: { id: true, documentType: true, createdAt: true } } },
    });
    return latest ?? { status: VerificationStatus.NOT_STARTED, level: 'NONE', documents: [] };
  }
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getProfile(user.id);
  }

  @Patch('me')
  async updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return withMessage(await this.usersService.updateProfile(user.id, dto), 'Profile updated.');
  }

  @Get('me/verification')
  getVerification(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getIdentityStatus(user.id);
  }

  @Post('me/verification')
  async submitVerification(@CurrentUser() user: AuthenticatedUser, @Body() dto: SubmitKycDto) {
    return withMessage(
      await this.usersService.submitIdentityVerification(user.id, dto),
      'Identity verification submitted.',
    );
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
