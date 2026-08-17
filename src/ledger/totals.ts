/**
 * Umumiy hisoblash bazasi — BITTA aggregation pass.
 *
 * Natija: period × hisob × cf × cfLabel × (closing yoki yo'q) kesimida debit/credit yig'indisi.
 * Uchala hisobot ham, reconcile ham shu bitta natijadan foydalanadi — shuning uchun
 * ular orasida divergensiya bo'lishi PRINSIPIAL ravishda mumkin emas.
 *
 * Texnik topshiriqning 7.1-bo'limidagi kalitga `cfLabel` qo'shilgan: pul oqimi hisoboti
 * `operating.inflows.student_payments` kabi detal talab qiladi, cfLabel'siz uni olish uchun
 * ikkinchi so'rov kerak bo'lardi. Kalit kengaygani bilan qatorlar soni baribir kichik
 * (36 oy × 14 hisob × cf × label ≈ bir necha ming qator), pass esa bitta bo'lib qoladi.
 */

import type { PipelineStage } from 'mongoose';
import type { Tiyin } from '../domain/money';
import type { Period } from '../domain/period';
import type { CashFlowCategory, CfLabel } from '../domain/types';
import { JournalEntry } from '../models/JournalEntry';

export interface TotalRow {
  period: Period;
  accountCode: string;
  cf: CashFlowCategory | null;
  cfLabel: CfLabel | null;
  closing: boolean;
  debit: Tiyin;
  credit: Tiyin;
}

export interface TotalsFilter {
  /** Bitta oy. */
  period?: Period;
  /** Oylar oralig'i (ikkala chekka ham kiradi). */
  from?: Period;
  to?: Period;
}

function buildMatch(filter: TotalsFilter = {}): Record<string, unknown> | undefined {
  if (filter.period) return { period: filter.period };
  if (filter.from || filter.to) {
    const period: Record<string, string> = {};
    if (filter.from) period.$gte = filter.from;
    if (filter.to) period.$lte = filter.to;
    return { period };
  }
  return undefined;
}

/** 7.1 — yagona aggregation pass. */
export async function loadTotals(filter: TotalsFilter = {}): Promise<TotalRow[]> {
  const match = buildMatch(filter);
  const pipeline: PipelineStage[] = [];
  if (match) pipeline.push({ $match: match });
  pipeline.push(
    { $unwind: '$lines' },
    {
      $group: {
        _id: {
          period: '$period',
          account: '$lines.accountCode',
          cf: '$lines.cf',
          cfLabel: '$lines.cfLabel',
          closing: { $eq: ['$entryType', 'closing'] },
        },
        debit: { $sum: '$lines.debit' },
        credit: { $sum: '$lines.credit' },
      },
    },
  );

  const raw = await JournalEntry.aggregate<{
    _id: {
      period: Period;
      account: string;
      cf?: CashFlowCategory;
      cfLabel?: CfLabel;
      closing: boolean;
    };
    debit: number;
    credit: number;
  }>(pipeline).allowDiskUse(true);

  return raw.map((row) => ({
    period: row._id.period,
    accountCode: row._id.account,
    cf: row._id.cf ?? null,
    cfLabel: row._id.cfLabel ?? null,
    closing: row._id.closing,
    debit: row.debit,
    credit: row.credit,
  }));
}

/** Natijadagi barcha oylar, o'sish tartibida. */
export function periodsOf(rows: TotalRow[]): Period[] {
  return [...new Set(rows.map((r) => r.period))].sort();
}

/** Berilgan shart bo'yicha (debit − credit) yig'indisi. */
export function sumDebitMinusCredit(rows: TotalRow[], where: (r: TotalRow) => boolean): Tiyin {
  let total = 0;
  for (const row of rows) if (where(row)) total += row.debit - row.credit;
  return total;
}

/** Berilgan shart bo'yicha (credit − debit) yig'indisi. */
export function sumCreditMinusDebit(rows: TotalRow[], where: (r: TotalRow) => boolean): Tiyin {
  let total = 0;
  for (const row of rows) if (where(row)) total += row.credit - row.debit;
  return total;
}
