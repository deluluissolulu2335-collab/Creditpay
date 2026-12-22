import { Injectable } from '@nestjs/common';
import { PaymentMethodType, PaymentStatus } from '@prisma/client';
import { randomToken } from '../../common/utils/crypto.util';
import {
  PaymentProviderAdapter,
  ProviderCreateIntentInput,
  ProviderIntentResult,
  ProviderRefundResult,
  ProviderSetupSessionResult,
} from './payment-provider.interface';

/**
 * Isolated demonstration payment adapter.
 * NEVER handles real money, real card numbers, CVVs, or PINs.
 */
@Injectable()
export class SimulatedPaymentProvider implements PaymentProviderAdapter {
  readonly code = 'simulated';
  readonly isDemo = true;

  async createSetupSession(userId: string): Promise<ProviderSetupSessionResult> {
    const token = randomToken(16);
    const suffix = String(1000 + (Math.abs(hashCode(userId + token)) % 9000));
    return {
      setupSessionId: `sim_setup_${token}`,
      clientToken: `sim_ct_${token}`,
      hostedUrl: `https://sandbox.crede.example/tokenize/${token}`,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      simulatedMethodPreview: {
        providerMethodRef: `tok_sim_${token.slice(0, 12)}`,
        type: PaymentMethodType.CARD_TOKEN,
        brand: 'VISA',
        last4: suffix,
        expiryMonth: 12,
        expiryYear: 2029,
      },
    };
  }

  async createIntent(input: ProviderCreateIntentInput): Promise<ProviderIntentResult> {
    const token = randomToken(12);
    return {
      providerRef: `sim_pi_${token}`,
      status: PaymentStatus.REQUIRES_ACTION,
      clientToken: `sim_pi_secret_${token}`,
      checkoutUrl: `https://sandbox.crede.example/checkout/${input.reference}`,
    };
  }

  async confirmIntent(providerRef: string) {
    const id = randomToken(8);
    return {
      status: PaymentStatus.CAPTURED,
      authRef: `sim_auth_${providerRef.slice(-6)}_${id}`,
      captureRef: `sim_cap_${providerRef.slice(-6)}_${id}`,
    };
  }

  async cancelIntent(_providerRef: string) {
    return { status: PaymentStatus.CANCELLED };
  }

  async refundIntent(providerRef: string, _amountMinor: bigint, _reason?: string): Promise<ProviderRefundResult> {
    return {
      providerRefundRef: `sim_ref_${providerRef.slice(-6)}_${randomToken(6)}`,
      status: 'SUCCEEDED',
    };
  }
}

function hashCode(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return h;
}
