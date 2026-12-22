import { BadRequestException, ConflictException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { LedgerEntryDirection, Prisma } from '@prisma/client';
import { generateReference } from '../../common/utils/crypto.util';
import { serializeMoney } from '../../common/utils/money.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface JournalLineInput {
  accountCode: string;
  direction: LedgerEntryDirection;
  amountMinor: bigint;
  memo?: string;
}

export interface CreateJournalInput {
  eventRef: string;
  transactionRef?: string;
  description: string;
  currency?: string;
  isDemo?: boolean;
  reversesId?: string;
  lines: JournalLineInput[];
}

export function assertBalancedLines(lines: JournalLineInput[]): { totalDebit: bigint; totalCredit: bigint } {
  if (lines.length < 2) {
    throw new BadRequestException({
      code: 'LEDGER_MIN_TWO_LINES',
      message: 'A double-entry journal requires at least two entry lines.',
    });
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    if (line.amountMinor <= 0n) {
      throw new BadRequestException({
        code: 'LEDGER_INVALID_AMOUNT',
        message: 'Ledger entry amounts must be strictly positive minor units.',
      });
    }
    if (line.direction === LedgerEntryDirection.DEBIT) {
      totalDebit += line.amountMinor;
    } else {
      totalCredit += line.amountMinor;
    }
  }

  if (totalDebit !== totalCredit) {
    throw new BadRequestException({
      code: 'LEDGER_UNBALANCED',
      message: `Unbalanced ledger journal: debits (${totalDebit}) !== credits (${totalCredit}).`,
    });
  }

  return { totalDebit, totalCredit };
}

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async createJournal(input: CreateJournalInput, tx?: Prisma.TransactionClient) {
    const currency = (input.currency ?? 'INR').toUpperCase();
    const { totalDebit, totalCredit } = assertBalancedLines(input.lines);
    const db = tx ?? this.prisma;

    const existing = await db.ledgerJournal.findUnique({
      where: { eventRef: input.eventRef },
      include: { entries: true },
    });
    if (existing) {
      return existing;
    }

    const accountCodes = [...new Set(input.lines.map((l) => l.accountCode))];
    const accounts = await db.ledgerAccount.findMany({ where: { code: { in: accountCodes } } });
    const accountMap = new Map(accounts.map((a) => [a.code, a]));

    for (const code of accountCodes) {
      if (!accountMap.has(code)) {
        throw new NotFoundException({
          code: 'LEDGER_ACCOUNT_NOT_FOUND',
          message: `Ledger account code "${code}" does not exist.`,
        });
      }
    }

    const runCreate = async (client: Prisma.TransactionClient) =>
      client.ledgerJournal.create({
        data: {
          reference: generateReference('JRN'),
          eventRef: input.eventRef,
          transactionRef: input.transactionRef ?? null,
          description: input.description,
          currency,
          totalDebitMinor: totalDebit,
          totalCreditMinor: totalCredit,
          reversesId: input.reversesId ?? null,
          isDemo: input.isDemo ?? false,
          entries: {
            create: input.lines.map((line) => ({
              accountId: accountMap.get(line.accountCode)!.id,
              direction: line.direction,
              amountMinor: line.amountMinor,
              currency,
              memo: line.memo ?? null,
            })),
          },
        },
        include: { entries: true },
      });

    return tx ? runCreate(tx) : this.prisma.$transaction(runCreate);
  }

  /**
   * Immutable reversal: never updates or deletes historical journal entries.
   */
  async reverseJournal(journalId: string, eventRef: string, reason: string) {
    const original = await this.prisma.ledgerJournal.findUnique({
      where: { id: journalId },
      include: { entries: { include: { account: true } }, reversed: true },
    });
    if (!original) {
      throw new NotFoundException({ code: 'JOURNAL_NOT_FOUND', message: 'Ledger journal not found.' });
    }
    if (original.reversed) {
      throw new ConflictException({
        code: 'JOURNAL_ALREADY_REVERSED',
        message: 'This ledger journal has already been reversed.',
      });
    }

    return this.createJournal({
      eventRef,
      transactionRef: original.transactionRef ?? undefined,
      description: `Reversal of ${original.reference}: ${reason}`,
      currency: original.currency,
      isDemo: original.isDemo,
      reversesId: original.id,
      lines: original.entries.map((e) => ({
        accountCode: e.account.code,
        direction:
          e.direction === LedgerEntryDirection.DEBIT
            ? LedgerEntryDirection.CREDIT
            : LedgerEntryDirection.DEBIT,
        amountMinor: e.amountMinor,
        memo: `Reversal: ${reason}`,
      })),
    });
  }

  async reconcileLedger(currency = 'INR') {
    const [debitsAgg, creditsAgg, journalsCount] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({
        where: { direction: LedgerEntryDirection.DEBIT, currency },
        _sum: { amountMinor: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { direction: LedgerEntryDirection.CREDIT, currency },
        _sum: { amountMinor: true },
      }),
      this.prisma.ledgerJournal.count({ where: { currency } }),
    ]);

    const totalDebits = debitsAgg._sum.amountMinor ?? 0n;
    const totalCredits = creditsAgg._sum.amountMinor ?? 0n;
    const discrepancy = totalDebits - totalCredits;
    const balanced = discrepancy === 0n;

    const record = await this.prisma.reconciliationRecord.create({
      data: {
        reference: generateReference('REC'),
        scope: 'LEDGER',
        balanced,
        discrepancyMinor: discrepancy < 0n ? -discrepancy : discrepancy,
        currency,
        details: {
          journalsCount,
          totalDebitsMinor: totalDebits.toString(),
          totalCreditsMinor: totalCredits.toString(),
        },
      },
    });

    return {
      reference: record.reference,
      scope: record.scope,
      balanced,
      journalsCount,
      totalDebits: serializeMoney(totalDebits, currency),
      totalCredits: serializeMoney(totalCredits, currency),
      discrepancy: serializeMoney(record.discrepancyMinor, currency),
      checkedAt: record.createdAt.toISOString(),
    };
  }
}

@Module({
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
