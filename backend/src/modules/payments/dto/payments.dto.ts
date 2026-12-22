import { IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class CreatePaymentIntentDto {
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string in minor units.' })
  amountMinor!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO code.' })
  currency?: string;

  @IsString()
  @MaxLength(128)
  idempotencyKey!: string;

  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  providerCode?: string;
}

export class RefundPaymentDto {
  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string in minor units.' })
  amountMinor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsString()
  @MaxLength(128)
  idempotencyKey!: string;
}

export class CompleteDemoSetupDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  holderLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  brand?: string;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'last4 must be 4 digits.' })
  last4?: string;
}
