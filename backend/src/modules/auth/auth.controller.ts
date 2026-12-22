import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { AuthenticatedUser, CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { loadEnv } from '../../config/env';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
  VerifyMfaDto,
  WaitlistDto,
} from './dto/auth.dto';

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const env = loadEnv();
  const base = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    domain: env.COOKIE_DOMAIN || undefined,
  } as const;

  res.cookie('cp_access', accessToken, { ...base, maxAge: env.JWT_ACCESS_TTL_SECONDS * 1000, path: '/' });
  res.cookie('cp_refresh', refreshToken, {
    ...base,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
    path: `/${env.API_PREFIX}/auth`,
  });
}

function clearAuthCookies(res: Response) {
  const env = loadEnv();
  res.clearCookie('cp_access', { path: '/' });
  res.clearCookie('cp_refresh', { path: `/${env.API_PREFIX}/auth` });
}

function reqMeta(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.header('user-agent'),
    requestId: (req as Request & { requestId?: string }).requestId,
  };
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    const result = await this.authService.register(dto, reqMeta(req));
    return withMessage(result, 'Account registered successfully.');
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return withMessage(await this.authService.verifyEmail(dto.token), 'Email verified.');
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.login(dto, reqMeta(req));
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return withMessage(result, 'Signed in successfully.');
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: RefreshTokenDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookieRefresh = (req as Request & { cookies?: Record<string, string> }).cookies?.cp_refresh;
    const result = await this.authService.rotateRefreshToken(dto.refreshToken ?? cookieRefresh, reqMeta(req));
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return withMessage(result, 'Session refreshed.');
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    await this.authService.logoutSession(user.id, user.sessionId);
    clearAuthCookies(res);
    return withMessage({ loggedOut: true }, 'Signed out from this device.');
  }

  @ApiBearerAuth()
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  async logoutAll(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    await this.authService.logoutAllSessions(user.id);
    clearAuthCookies(res);
    return withMessage({ loggedOutAll: true }, 'Signed out from all devices.');
  }

  @ApiBearerAuth()
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      include: { profile: true, roles: true, mfaConfiguration: { select: { enabled: true } } },
    });
    return {
      id: user.id,
      email: record?.email ?? user.email,
      status: record?.status,
      emailVerified: Boolean(record?.emailVerifiedAt),
      roles: record?.roles.map((r) => r.role) ?? user.roles,
      mfaEnabled: Boolean(record?.mfaConfiguration?.enabled),
      mfaVerified: user.mfaVerified,
      isDemo: user.isDemo,
      profile: record?.profile
        ? {
            firstName: record.profile.firstName,
            lastName: record.profile.lastName,
            phone: record.profile.phone,
            currency: record.profile.currency,
          }
        : null,
    };
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return withMessage(
      await this.authService.requestPasswordReset(dto.email),
      'If an account exists for that email, recovery instructions have been issued.',
    );
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return withMessage(await this.authService.resetPassword(dto), 'Password updated.');
  }

  @ApiBearerAuth()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto) {
    return withMessage(await this.authService.changePassword(user.id, dto), 'Password changed.');
  }

  @ApiBearerAuth()
  @Post('mfa/setup')
  async setupMfa(@CurrentUser() user: AuthenticatedUser) {
    return withMessage(await this.authService.setupMfa(user.id, user.email), 'MFA setup initialized.');
  }

  @ApiBearerAuth()
  @Post('mfa/enable')
  @HttpCode(HttpStatus.OK)
  async enableMfa(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyMfaDto) {
    return withMessage(await this.authService.enableMfa(user.id, user.sessionId, dto.code), 'MFA enabled.');
  }

  @Public()
  @Post('waitlist')
  @HttpCode(HttpStatus.OK)
  async waitlist(@Body() dto: WaitlistDto) {
    return withMessage(await this.authService.joinWaitlist(dto), 'Early access request recorded.');
  }
}
