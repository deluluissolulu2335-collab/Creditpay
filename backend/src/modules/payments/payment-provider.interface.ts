import { PaymentMethodType, PaymentStatus } from '@prisma/client';

export interface ProviderCreateIntentInput {
  reference: string;
  amountMinor: bigint;
  currency: string;
  description?: string;
  paymentMethodRef?: string;
}

export interface ProviderIntentResult {
  providerRef: string;
  status: PaymentStatus;
  clientToken: string;
  checkoutUrl?: string;
}

export interface ProviderRefundResult {
  providerRefundRef: string;
  status: 'SUCCEEDED' | 'PENDING' | 'FAILED';
}

export interface ProviderSetupSessionResult {
  setupSessionId: string;
  clientToken: string;
  hostedUrl: string;
  expiresAt: string;
  // In DEMO_MODE only, allows completing tokenization without a real gateway
  simulatedMethodPreview?: {
    providerMethodRef: string;
    type: PaymentMethodType;
    brand: string;
    last4: string;
    expiryMonth: number;
    expiryYear: number;
  };
}

export interface PaymentProviderAdapter {
  readonly code: string;
  readonly isDemo: boolean;
  createSetupSession(userId: string): Promise<ProviderSetupSessionResult>;
  createIntent(input: ProviderCreateIntentInput): Promise<ProviderIntentResult>;
  confirmIntent(providerRef: string): Promise<{ status: PaymentStatus; authRef: string; captureRef: string }>;
  cancelIntent(providerRef: string): Promise<{ status: PaymentStatus }>;
  refundIntent(providerRef: string, amountMinor: bigint, reason?: string): Promise<ProviderRefundResult>;
}
