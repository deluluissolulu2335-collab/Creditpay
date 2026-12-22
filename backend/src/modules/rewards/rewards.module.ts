import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/auth.decorators';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { LedgerModule } from '../ledger/ledger.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CreatePayoutRequestDto } from './dto/rewards.dto';
import { Public } from '../../common/decorators/auth.decorators';
import { RewardsService } from './rewards.service';

@ApiTags('rewards')
@ApiBearerAuth()
@Controller('rewards')
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  // Public campaign rate config for frontend estimator (no user data exposed)
  @Public()
  @Get('calculator-config')
  calculatorConfig() {
    return this.rewards.getActiveCampaignConfig();
  }

  // Static routes MUST be declared before ':id'
  @Get('overview')
  getOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.rewards.getOverview(user.id);
  }

  @Get('history')
  getHistory(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationDto) {
    return this.rewards.getHistory(user.id, query.page, query.limit);
  }

  @Get('eligibility')
  getEligibility(@CurrentUser() user: AuthenticatedUser) {
    return this.rewards.getEligibility(user.id);
  }

  @Get('payouts')
  getPayouts(@CurrentUser() user: AuthenticatedUser) {
    return this.rewards.getPayouts(user.id);
  }

  @Post('payout-requests')
  async createPayoutRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePayoutRequestDto,
  ) {
    return withMessage(
      await this.rewards.createPayoutRequest(user.id, dto),
      'Payout request submitted for review.',
    );
  }

  @Get(':id')
  getById(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rewards.getById(user.id, id);
  }
}

@Module({
  imports: [LedgerModule, NotificationsModule],
  controllers: [RewardsController],
  providers: [RewardsService],
  exports: [RewardsService],
})
export class RewardsModule {}
