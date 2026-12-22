import { OrderStatus, PaymentStatus } from '@prisma/client';

/**
 * Explicit payment state machine. Invalid transitions are rejected.
 */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: ['PENDING', 'REQUIRES_ACTION', 'AUTHORIZED', 'FAILED', 'CANCELLED'],
  PENDING: ['REQUIRES_ACTION', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED'],
  REQUIRES_ACTION: ['PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED'],
  AUTHORIZED: ['CAPTURED', 'CANCELLED', 'FAILED', 'DISPUTED'],
  CAPTURED: ['SETTLED', 'REFUNDED', 'DISPUTED'],
  SETTLED: ['REFUNDED', 'DISPUTED'],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: ['DISPUTED'],
  DISPUTED: ['SETTLED', 'REFUNDED'],
};

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}

/**
 * Explicit marketplace order state machine.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  INITIATED: ['PAYMENT_PENDING', 'CANCELLED'],
  PAYMENT_PENDING: ['PAYMENT_CONFIRMED', 'CANCELLED'],
  PAYMENT_CONFIRMED: ['PROCESSING', 'CONFIRMED', 'REFUND_PENDING', 'CANCELLED', 'DISPUTED'],
  PROCESSING: ['CONFIRMED', 'COMPLETED', 'REFUND_PENDING', 'CANCELLED', 'DISPUTED'],
  CONFIRMED: ['COMPLETED', 'REFUND_PENDING', 'DISPUTED'],
  COMPLETED: ['REFUND_PENDING', 'DISPUTED'],
  CANCELLED: [],
  REFUND_PENDING: ['REFUNDED', 'DISPUTED'],
  REFUNDED: ['DISPUTED'],
  DISPUTED: ['CONFIRMED', 'COMPLETED', 'REFUNDED'],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/**
 * Forbidden keys that MUST never enter the backend API (PCI-DSS boundary).
 */
export const FORBIDDEN_PAYMENT_KEYS = new Set([
  'cardnumber',
  'card_number',
  'pan',
  'cvv',
  'cvc',
  'cvv2',
  'pin',
  'track1',
  'track2',
  'magneticstripe',
  'magnetic_stripe',
]);

export const LEDGER_ACCOUNT_CODES = {
  ASSET_PAYMENT_CLEARING: 'ASSET_PAYMENT_CLEARING',
  ASSET_PLATFORM_CASH: 'ASSET_PLATFORM_CASH',
  LIABILITY_MERCHANT_PAYABLE: 'LIABILITY_MERCHANT_PAYABLE',
  LIABILITY_REWARDS_PENDING: 'LIABILITY_REWARDS_PENDING',
  LIABILITY_REWARDS_PAYABLE: 'LIABILITY_REWARDS_PAYABLE',
  LIABILITY_REFUNDS_PAYABLE: 'LIABILITY_REFUNDS_PAYABLE',
  REVENUE_PLATFORM_FEES: 'REVENUE_PLATFORM_FEES',
  REVENUE_REWARD_SHARE: 'REVENUE_REWARD_SHARE',
  EXPENSE_REWARDS_PROMO: 'EXPENSE_REWARDS_PROMO',
} as const;
