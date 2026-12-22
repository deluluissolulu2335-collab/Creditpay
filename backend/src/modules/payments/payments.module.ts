import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { FraudModule } from '../fraud/fraud.module';
import { LedgerModule } from '../ledger/ledger.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersModule } from '../orders/orders.module';
import { RewardsModule } from '../rewards/rewards.module';
import { CompleteDemoSetupDto, CreatePaymentIntentDto, RefundPaymentDto } from './dto/payments.dto';
import { PaymentsService } from './payments.service';
import { SimulatedPaymentProvider } from './simulated-payment.provider';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  // Public catalog of authorized UPI & e-Banking rails (frontend + backend shoulder-to-shoulder)
  @Public()
  @Get('methods-catalog')
  methodsCatalog() {
    return {
      complianceNotice:
        'All payments execute through licensed payment-provider/PSP flows. CREDÉ never stores UPI PINs, banking passwords, CVVs, or raw card numbers, and does not facilitate third-party card-credential sharing.',
      rails: [
        { code: 'gpay', name: 'Google Pay', category: 'UPI', tagline: 'Fast UPI app intent', accent: '#4285F4', status: 'SUPPORTED_VIA_PSP' },
        { code: 'phonepe', name: 'PhonePe', category: 'UPI', tagline: 'Instant UPI & autopay', accent: '#5F259F', status: 'SUPPORTED_VIA_PSP' },
        { code: 'navi', name: 'Navi UPI', category: 'UPI', tagline: 'Simple QR & UPI pay', accent: '#00C853', status: 'SUPPORTED_VIA_PSP' },
        { code: 'paytm', name: 'Paytm', category: 'UPI', tagline: 'UPI & wallet rails', accent: '#00BAF2', status: 'SUPPORTED_VIA_PSP' },
        { code: 'bhim', name: 'BHIM UPI', category: 'UPI', tagline: 'NPCI direct UPI', accent: '#1A73E8', status: 'SUPPORTED_VIA_PSP' },
        { code: 'amazon-pay', name: 'Amazon Pay', category: 'UPI', tagline: 'Seamless UPI checkout', accent: '#FF9900', status: 'SUPPORTED_VIA_PSP' },
        { code: 'cred-upi', name: 'CRED UPI', category: 'UPI', tagline: 'One-tap UPI approval', accent: '#110F25', status: 'SUPPORTED_VIA_PSP' },
        { code: 'netbanking', name: 'e-Banking', category: 'EBANKING', tagline: 'HDFC · SBI · ICICI · Axis', accent: '#28634C', status: 'SUPPORTED_VIA_PSP' },
      ],
    };
  }

  @Post('intents')
  async createIntent(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreatePaymentIntentDto) {
    return withMessage(await this.payments.createIntent(user.id, dto), 'Payment intent created.');
  }

  // Static '/history' MUST be declared before ':id'
  @Get('history')
  getHistory(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationDto) {
    return this.payments.getHistory(user.id, query.page, query.limit);
  }

  @Get(':id')
  getById(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getById(user.id, id);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return withMessage(await this.payments.confirmIntent(user.id, id), 'Payment confirmed.');
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return withMessage(await this.payments.cancelIntent(user.id, id), 'Payment cancelled.');
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  async refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundPaymentDto,
  ) {
    return withMessage(await this.payments.refundIntent(user.id, id, dto), 'Refund processed.');
  }
}

@ApiTags('payment-methods')
@ApiBearerAuth()
@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.listPaymentMethods(user.id);
  }

  @Post('setup-session')
  async setupSession(@CurrentUser() user: AuthenticatedUser, @Body() dto: CompleteDemoSetupDto) {
    return withMessage(
      await this.payments.createSetupSession(user.id, dto),
      'Tokenization setup session created.',
    );
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return withMessage(await this.payments.deletePaymentMethod(user.id, id), 'Payment method removed.');
  }
}

@Module({
  imports: [LedgerModule, OrdersModule, RewardsModule, FraudModule, NotificationsModule],
  controllers: [PaymentsController, PaymentMethodsController],
  providers: [PaymentsService, SimulatedPaymentProvider],
  exports: [PaymentsService],
})
export class PaymentsModule {}
