/**
 * Oy oxiri yopilishi (closing entry) — 6.12.
 *
 *   Dr 4000  oyning jami daromadi
 *       Cr 5000/5100/5200/5300/5400  har biri oyning jami xarajati
 *       Cr 3900  sof foyda        (zarar bo'lsa Dr 3900)
 *
 * Nima uchun kerak: closing entry daromad va xarajat hisoblarini nolga tushirib,
 * natijani 3900 ga ko'chiradi. 3900 ga BOSHQA hech qayerdan tegilmaydi, shuning uchun
 * "oyning sof foydasi === 3900 balansining shu oydagi o'zgarishi" tekshiruvi
 * HAQIQIY tekshiruvga aylanadi — u avtomatik bajariladigan trivial tenglik emas.
 *
 * Manba: shu oyning `entryType !== 'closing'` line'lari (texnik topshiriq 6.12).
 */

import { EXPENSE_ACCOUNTS, REVENUE_ACCOUNTS, RETAINED_EARNINGS } from '../domain/accounts';
import { formatSum, type Tiyin } from '../domain/money';
import { assertPeriod, type Period, periodEnd } from '../domain/period';
import type { JournalEntryDoc, JournalLine } from '../domain/types';
import { JournalEntry } from '../models/JournalEntry';
import { postEntry } from './post';
import { loadTotals } from './totals';

export interface CloseResult {
  period: Period;
  revenue: Tiyin;
  expenses: Tiyin;
  netProfit: Tiyin;
  /** Yopiladigan hech narsa bo'lmasa (daromad ham, xarajat ham 0) — null. */
  entry: JournalEntryDoc | null;
}

export async function isMonthClosed(period: Period): Promise<boolean> {
  assertPeriod(period);
  return (await JournalEntry.countDocuments({ period, entryType: 'closing' })) > 0;
}

/**
 * Oyni QAYTA OCHISH — shu oyning closing entry'sini o'chiradi.
 *
 * Bu jurnaldagi yagona ruxsat etilgan o'chirish amali va u ataylab shunday:
 * yopilgan oyga yangi provodka qo'shilsa, 3-tenglik (sof foyda = Δ3900) buziladi.
 * Shuning uchun tartib qat'iy: oyni qayta och → tuzat → qayta yop.
 * Closing entry hosila yozuv — u boshqa provodkalardan hisoblanadi, ya'ni uni
 * o'chirish hech qanday BIRLAMCHI ma'lumotni yo'qotmaydi.
 */
export async function reopenMonth(period: Period): Promise<{ deleted: number }> {
  assertPeriod(period);
  const result = await JournalEntry.deleteMany({ period, entryType: 'closing' });
  return { deleted: result.deletedCount ?? 0 };
}

export async function closeMonth(period: Period): Promise<CloseResult> {
  assertPeriod(period);
  if (await isMonthClosed(period)) {
    throw new Error(`${period} allaqachon yopilgan — ikkinchi closing entry yozilmaydi`);
  }

  // Faqat biznes provodkalari: closing entry o'zini o'zi yopib qolmasligi kerak.
  const rows = (await loadTotals({ period })).filter((r) => !r.closing);

  const revenueByAccount = new Map<string, Tiyin>();
  const expenseByAccount = new Map<string, Tiyin>();
  for (const row of rows) {
    if (REVENUE_ACCOUNTS.includes(row.accountCode)) {
      // daromad — kredit hisob
      const prev = revenueByAccount.get(row.accountCode) ?? 0;
      revenueByAccount.set(row.accountCode, prev + row.credit - row.debit);
    } else if (EXPENSE_ACCOUNTS.includes(row.accountCode)) {
      // xarajat — debet hisob
      const prev = expenseByAccount.get(row.accountCode) ?? 0;
      expenseByAccount.set(row.accountCode, prev + row.debit - row.credit);
    }
  }

  const lines: JournalLine[] = [];

  // Daromadning kredit qoldig'ini nolga tushirish → teskari tomonga yozamiz.
  let revenue = 0;
  for (const code of REVENUE_ACCOUNTS) {
    const amount = revenueByAccount.get(code) ?? 0;
    if (amount === 0) continue;
    revenue += amount;
    lines.push(
      amount > 0
        ? { accountCode: code, debit: amount, credit: 0 }
        : { accountCode: code, debit: 0, credit: -amount },
    );
  }

  // Xarajatning debet qoldig'ini nolga tushirish.
  let expenses = 0;
  for (const code of EXPENSE_ACCOUNTS) {
    const amount = expenseByAccount.get(code) ?? 0;
    if (amount === 0) continue;
    expenses += amount;
    lines.push(
      amount > 0
        ? { accountCode: code, debit: 0, credit: amount }
        : { accountCode: code, debit: -amount, credit: 0 },
    );
  }

  const netProfit = revenue - expenses;

  // Balanslashtiruvchi "plug" emas: bu qator aynan foyda ta'rifi bo'yicha hisoblanadi
  // (daromad − xarajat) va u yozilgach Σdebit === Σcredit MATEMATIK ravishda bajariladi.
  if (netProfit > 0) {
    lines.push({ accountCode: RETAINED_EARNINGS, debit: 0, credit: netProfit });
  } else if (netProfit < 0) {
    lines.push({ accountCode: RETAINED_EARNINGS, debit: -netProfit, credit: 0 });
  }

  if (lines.length === 0) {
    // Oyda umuman daromad ham, xarajat ham bo'lmagan (masalan faqat kapital kiritilgan oy).
    return { period, revenue: 0, expenses: 0, netProfit: 0, entry: null };
  }

  const entry = await postEntry({
    date: periodEnd(period), // oyning oxirgi kuni, UTC yarim tun
    entryType: 'closing',
    sourceType: 'month_close',
    sourceId: period,
    description: `${period} yopildi — daromad ${formatSum(revenue)}, xarajat ${formatSum(
      expenses,
    )}, sof foyda ${formatSum(netProfit)}`,
    lines,
  });

  return { period, revenue, expenses, netProfit, entry };
}
