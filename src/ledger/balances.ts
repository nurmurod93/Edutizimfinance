/**
 * Qoldiqlar — berilgan sanaga (shu sana kiritilgan holda) hisoblanadi.
 *
 * MUHIM: closing entry'lar ham hisobga olinadi. Aks holda 3900 (taqsimlanmagan foyda)
 * hech qachon to'lmasdi va balans tenglamasi buzilardi.
 */

import { ACCOUNTS, A, signedBalance } from '../domain/accounts';
import type { Tiyin } from '../domain/money';
import { assertUtcMidnight } from '../domain/period';
import { JournalEntry } from '../models/JournalEntry';

interface AccountAgg {
  _id: string;
  debit: number;
  credit: number;
}

/**
 * Barcha hisoblarning `date` (shu kun ham kiradi) holatidagi qoldig'i — bitta aggregation.
 * Qoldiq ishorasi hisob turiga mos: aktiv/xarajat → debit − credit, qolganlari → credit − debit.
 */
export async function balancesAsOf(date: Date): Promise<Map<string, Tiyin>> {
  assertUtcMidnight(date);
  const rows = await JournalEntry.aggregate<AccountAgg>([
    { $match: { date: { $lte: date } } },
    { $unwind: '$lines' },
    {
      $group: {
        _id: '$lines.accountCode',
        debit: { $sum: '$lines.debit' },
        credit: { $sum: '$lines.credit' },
      },
    },
  ]).allowDiskUse(true);

  // Hamma hisob kalit sifatida bo'lsin — iste'molchi `?? 0` yozib yurmasin.
  const result = new Map<string, Tiyin>(ACCOUNTS.map((a) => [a.code, 0]));
  for (const row of rows) {
    result.set(row._id, signedBalance(row._id, row.debit, row.credit));
  }
  return result;
}

/** Bitta hisob qoldig'i. Index: { 'lines.accountCode': 1, date: 1 }. */
export async function balanceAsOf(accountCode: string, date: Date): Promise<Tiyin> {
  assertUtcMidnight(date);
  const rows = await JournalEntry.aggregate<AccountAgg>([
    { $match: { date: { $lte: date }, 'lines.accountCode': accountCode } },
    { $unwind: '$lines' },
    { $match: { 'lines.accountCode': accountCode } },
    {
      $group: {
        _id: '$lines.accountCode',
        debit: { $sum: '$lines.debit' },
        credit: { $sum: '$lines.credit' },
      },
    },
  ]);
  if (rows.length === 0) return 0;
  return signedBalance(accountCode, rows[0].debit, rows[0].credit);
}

/** Kassa + bank. Pul oqimi hisobotining "opening" va "closing" qatorlari shu. */
export async function cashBalanceAsOf(date: Date): Promise<Tiyin> {
  const balances = await balancesAsOf(date);
  return (balances.get(A.KASSA) ?? 0) + (balances.get(A.BANK) ?? 0);
}
