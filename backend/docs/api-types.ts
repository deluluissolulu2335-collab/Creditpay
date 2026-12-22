/**
 * Shared TypeScript API contract types for the CREDÉ Next.js / React frontend.
 * Monetary amounts are serialized as integer minor-unit strings (e.g. paise).
 */

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  message: string;
  requestId: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
  };
  requestId: string;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface MoneyValue {
  amountMinor: string;
  currency: string;
  formatted: string;
}

export type RoleName = 'CUSTOMER' | 'REWARDS_PARTICIPANT' | 'ADMIN';

export type PaymentStatus =
  | 'CREATED'
  | 'PENDING'
  | 'REQUIRES_ACTION'
  | 'AUTHORIZED'
  | 'CAPTURED'
  | 'SETTLED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'DISPUTED';

export type MarketplaceIntegrationStatus =
  | 'NOT_CONNECTED'
  | 'SANDBOX'
  | 'SIMULATED'
  | 'PENDING_APPROVAL'
  | 'ACTIVE'
  | 'DEGRADED'
  | 'DISABLED';

export interface MarketplaceSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  logoRef: string;
  browseUrl: string | null;
  integrationStatus: MarketplaceIntegrationStatus;
  supportedFeatures: string[];
  checkoutAvailable: boolean;
  isDemo: boolean;
}

export interface PaymentMethodSummary {
  id: string;
  type: 'CARD_TOKEN' | 'UPI_MANDATE' | 'BANK_ACCOUNT_TOKEN' | 'WALLET_TOKEN';
  brand: string | null;
  last4: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  holderLabel: string | null;
  isDefault: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface PaymentIntentSummary {
  id: string;
  reference: string;
  providerRef: string | null;
  orderId: string | null;
  amount: MoneyValue;
  fee: MoneyValue;
  status: PaymentStatus;
  description: string | null;
  clientToken: string | null;
  checkoutUrl: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RewardsOverview {
  isDemo: boolean;
  currency: string;
  pending: MoneyValue;
  approved: MoneyValue;
  payable: MoneyValue;
  paid: MoneyValue;
  reversed: MoneyValue;
  notice: string;
  activeCampaign: {
    code: string;
    name: string;
    totalPercent: string;
    platformPercent: string;
    participantPercent: string;
    isDemo: boolean;
  } | null;
}

export interface DashboardOverview {
  greeting: { firstName: string; isDemo: boolean };
  accountStatus: {
    verificationStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
    mfaEnabled: boolean;
    activeSessions: number;
    unreadNotifications: number;
  };
  paymentActivity: {
    totalTransactions: number;
    recentTransactions: PaymentIntentSummary[];
  };
  rewards: {
    payable: MoneyValue;
    pending: MoneyValue;
    paid: MoneyValue;
    activeCampaign: RewardsOverview['activeCampaign'];
  };
  connectedPaymentMethods: PaymentMethodSummary[];
  notice?: string;
}
