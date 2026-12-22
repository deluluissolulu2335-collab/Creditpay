import { OrderStatus, PaymentStatus } from '@prisma/client';
import {
  canTransitionOrder,
  canTransitionPayment,
} from '../common/constants/state-machines';
import {
  decryptSecret,
  encryptSecret,
  generateTotpCode,
  generateTotpSecret,
  signWebhookPayload,
  verifyTotpCode,
  verifyWebhookSignature,
} from '../common/utils/crypto.util';
import {
  calculateRewardSplit,
  formatMinorUnits,
  parseMinorUnits,
} from '../common/utils/money.util';
import { assertBalancedLines } from '../modules/ledger/ledger.module';
import { LedgerEntryDirection } from '@prisma/client';

describe('Financial & Security Core Invariants', () => {
  describe('Money & Reward Split (BigInt minor units)', () => {
    it('calculates exact ₹10,000 × 0.5% split (₹50 total = ₹20 platform + ₹30 participant)', () => {
      const base = parseMinorUnits('1000000'); // ₹10,000.00
      const split = calculateRewardSplit(base, 50, 20, 30);

      expect(split.totalRewardMinor).toBe(5000n);
      expect(split.platformRewardMinor).toBe(2000n);
      expect(split.participantMinor).toBe(3000n);
      expect(formatMinorUnits(split.totalRewardMinor, 'INR')).toBe('₹50.00');
      expect(formatMinorUnits(split.platformRewardMinor, 'INR')).toBe('₹20.00');
      expect(formatMinorUnits(split.participantMinor, 'INR')).toBe('₹30.00');
    });

    it('guarantees platform + participant === total even on odd paise amounts', () => {
      const split = calculateRewardSplit(123456n, 50, 20, 30);
      expect(split.platformRewardMinor + split.participantMinor).toBe(split.totalRewardMinor);
    });

    it('rejects mismatched basis points', () => {
      expect(() => calculateRewardSplit(100000n, 50, 25, 30)).toThrow();
    });
  });

  describe('Double-entry ledger invariant', () => {
    it('accepts balanced multi-line journals', () => {
      const res = assertBalancedLines([
        { accountCode: 'EXPENSE_REWARDS_PROMO', direction: LedgerEntryDirection.DEBIT, amountMinor: 5000n },
        { accountCode: 'LIABILITY_REWARDS_PENDING', direction: LedgerEntryDirection.CREDIT, amountMinor: 3000n },
        { accountCode: 'REVENUE_REWARD_SHARE', direction: LedgerEntryDirection.CREDIT, amountMinor: 2000n },
      ]);
      expect(res.totalDebit).toBe(5000n);
      expect(res.totalCredit).toBe(5000n);
    });

    it('rejects unbalanced journals', () => {
      expect(() =>
        assertBalancedLines([
          { accountCode: 'A', direction: LedgerEntryDirection.DEBIT, amountMinor: 5000n },
          { accountCode: 'B', direction: LedgerEntryDirection.CREDIT, amountMinor: 4999n },
        ]),
      ).toThrow();
    });

    it('rejects zero or negative amounts', () => {
      expect(() =>
        assertBalancedLines([
          { accountCode: 'A', direction: LedgerEntryDirection.DEBIT, amountMinor: 0n },
          { accountCode: 'B', direction: LedgerEntryDirection.CREDIT, amountMinor: 0n },
        ]),
      ).toThrow();
    });
  });

  describe('State machines', () => {
    it('enforces valid payment transitions and blocks invalid ones', () => {
      expect(canTransitionPayment(PaymentStatus.REQUIRES_ACTION, PaymentStatus.CAPTURED)).toBe(true);
      expect(canTransitionPayment(PaymentStatus.CAPTURED, PaymentStatus.REFUNDED)).toBe(true);
      expect(canTransitionPayment(PaymentStatus.FAILED, PaymentStatus.CAPTURED)).toBe(false);
      expect(canTransitionPayment(PaymentStatus.CANCELLED, PaymentStatus.SETTLED)).toBe(false);
    });

    it('enforces valid order transitions', () => {
      expect(canTransitionOrder(OrderStatus.INITIATED, OrderStatus.PAYMENT_PENDING)).toBe(true);
      expect(canTransitionOrder(OrderStatus.CANCELLED, OrderStatus.COMPLETED)).toBe(false);
    });
  });

  describe('Webhook HMAC verification & replay window', () => {
    const secret = 'test-webhook-secret-12345';
    const raw = Buffer.from(JSON.stringify({ eventId: 'evt_1', eventType: 'payment.captured' }));

    it('verifies valid signature within tolerance window', () => {
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = signWebhookPayload(raw, ts, secret);
      expect(verifyWebhookSignature(raw, ts, sig, secret, 300)).toBe(true);
    });

    it('rejects tampered payload or stale timestamp', () => {
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = signWebhookPayload(raw, ts, secret);
      expect(verifyWebhookSignature(Buffer.from('{"tampered":true}'), ts, sig, secret, 300)).toBe(false);

      const oldTs = String(Math.floor(Date.now() / 1000) - 999);
      const oldSig = signWebhookPayload(raw, oldTs, secret);
      expect(verifyWebhookSignature(raw, oldTs, oldSig, secret, 300)).toBe(false);
    });
  });

  describe('TOTP MFA & AES-256-GCM encryption', () => {
    it('round-trips AES-256-GCM encrypted secrets', () => {
      const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const cipher = encryptSecret('top-secret-totp', key);
      expect(decryptSecret(cipher, key)).toBe('top-secret-totp');
    });

    it('generates and verifies valid RFC-6238 TOTP codes', () => {
      const secret = generateTotpSecret();
      const code = generateTotpCode(secret);
      expect(code).toMatch(/^\d{6}$/);
      expect(verifyTotpCode(secret, code)).toBe(true);
      expect(verifyTotpCode(secret, '000000')).toBe(false);
    });
  });
});
