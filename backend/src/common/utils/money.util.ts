/**
 * Integer minor-unit (paise / cents) monetary helpers.
 * ZERO JavaScript floating-point arithmetic is used for financial calculations.
 */

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function parseMinorUnits(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('Numeric monetary input must be a safe integer in minor units.');
    }
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid minor-unit integer string: "${value}"`);
  }
  return BigInt(trimmed);
}

export function formatMinorUnits(amountMinor: bigint, currency = 'INR'): string {
  const negative = amountMinor < 0n;
  const abs = negative ? -amountMinor : amountMinor;
  const major = abs / 100n;
  const minor = (abs % 100n).toString().padStart(2, '0');
  const majorFormatted = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol = CURRENCY_SYMBOLS[currency.toUpperCase()] ?? `${currency.toUpperCase()} `;
  return `${negative ? '-' : ''}${symbol}${majorFormatted}.${minor}`;
}

export function serializeMoney(amountMinor: bigint, currency = 'INR') {
  return {
    amountMinor: amountMinor.toString(),
    currency: currency.toUpperCase(),
    formatted: formatMinorUnits(amountMinor, currency),
  };
}

export interface RewardSplitResult {
  totalRewardMinor: bigint;
  platformRewardMinor: bigint;
  participantMinor: bigint;
}

/**
 * Computes reward split using exact BigInt arithmetic in basis points (10000 bps = 100%).
 * Guarantees: platformRewardMinor + participantMinor === totalRewardMinor.
 * Example: ₹10,000.00 (1000000n) at 50 bps total (20 platform / 30 participant):
 *   total = 5000n (₹50.00), platform = 2000n (₹20.00), participant = 3000n (₹30.00).
 */
export function calculateRewardSplit(
  baseAmountMinor: bigint,
  totalBps: number,
  platformBps: number,
  participantBps: number,
  maxRewardMinor?: bigint | null,
): RewardSplitResult {
  if (baseAmountMinor < 0n) {
    throw new Error('Base amount cannot be negative.');
  }
  if (
    !Number.isInteger(totalBps) ||
    !Number.isInteger(platformBps) ||
    !Number.isInteger(participantBps) ||
    totalBps < 0 ||
    platformBps < 0 ||
    participantBps < 0
  ) {
    throw new Error('Reward basis points must be non-negative integers.');
  }
  if (platformBps + participantBps !== totalBps) {
    throw new Error('platformBps + participantBps must equal totalBps.');
  }
  if (totalBps === 0 || baseAmountMinor === 0n) {
    return { totalRewardMinor: 0n, platformRewardMinor: 0n, participantMinor: 0n };
  }

  let totalRewardMinor = (baseAmountMinor * BigInt(totalBps)) / 10000n;
  if (maxRewardMinor != null && totalRewardMinor > maxRewardMinor) {
    totalRewardMinor = maxRewardMinor;
  }

  const platformRewardMinor = (totalRewardMinor * BigInt(platformBps)) / BigInt(totalBps);
  // Remainder assigned deterministically so sum ALWAYS equals totalRewardMinor.
  const participantMinor = totalRewardMinor - platformRewardMinor;

  return { totalRewardMinor, platformRewardMinor, participantMinor };
}
