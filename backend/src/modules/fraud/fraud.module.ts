import { Injectable, Module } from '@nestjs/common';
import { RiskSeverity } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface RiskEvaluationResult {
  score: number;
  severity: RiskSeverity;
  signals: string[];
  flaggedForReview: boolean;
}

/**
 * Configurable risk & fraud monitoring engine.
 * Never auto-penalizes customers solely on an unverified score — creates review alerts.
 */
@Injectable()
export class FraudService {
  constructor(private readonly prisma: PrismaService) {}

  async assessPaymentAttempt(
    userId: string,
    entityRef: string,
    amountMinor: bigint,
  ): Promise<RiskEvaluationResult> {
    const signals: string[] = [];
    let score = 0;

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await this.prisma.paymentIntent.count({
      where: { userId, createdAt: { gte: oneHourAgo } },
    });

    if (recentCount >= 10) {
      score += 45;
      signals.push('HIGH_TRANSACTION_VELOCITY');
    } else if (recentCount >= 5) {
      score += 20;
      signals.push('ELEVATED_TRANSACTION_VELOCITY');
    }

    if (amountMinor >= 10_000_000n) {
      // >= ₹1,00,000.00
      score += 30;
      signals.push('HIGH_VALUE_PAYMENT');
    }

    const failedLogins = await this.prisma.securityEvent.count({
      where: {
        userId,
        eventType: 'LOGIN_FAILED',
        createdAt: { gte: oneHourAgo },
      },
    });
    if (failedLogins >= 3) {
      score += 25;
      signals.push('RECENT_FAILED_LOGINS');
    }

    const boundedScore = Math.min(100, score);
    const severity = this.mapSeverity(boundedScore);
    const flaggedForReview = boundedScore >= 70;

    const assessment = await this.prisma.fraudAssessment.create({
      data: {
        userId,
        entityRef,
        eventType: 'PAYMENT_INTENT',
        score: boundedScore,
        severity,
        signals,
      },
    });

    if (flaggedForReview) {
      await this.prisma.riskAlert.create({
        data: {
          userId,
          assessmentId: assessment.id,
          category: 'PAYMENT_RISK',
          severity,
          summary: `Payment ${entityRef} scored ${boundedScore}/100 (${signals.join(', ')}). Queued for manual review.`,
        },
      });
    }

    return { score: boundedScore, severity, signals, flaggedForReview };
  }

  private mapSeverity(score: number): RiskSeverity {
    if (score >= 80) return RiskSeverity.CRITICAL;
    if (score >= 60) return RiskSeverity.HIGH;
    if (score >= 30) return RiskSeverity.MEDIUM;
    return RiskSeverity.LOW;
  }
}

@Module({
  providers: [FraudService],
  exports: [FraudService],
})
export class FraudModule {}
