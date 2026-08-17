/**
 * Foyda va zarar (P&L) — 7.2.
 *
 * Manba: shu oyning `entryType !== 'closing'` line'lari.
 * Closing entry chiqarib tashlanadi, chunki u aynan shu daromad/xarajatlarni
 * teskari yozadi — kiritilsa hamma raqam 0 bo'lib chiqardi.
 *
 * Bitta aggregation pass (loadTotals), qolgani xotirada.
 */

import { A } from '../domain/accounts';
import type { Tiyin } from '../domain/money';
import { assertPeriod, type Period } from '../domain/period';
import { loadTotals, sumCreditMinusDebit, sumDebitMinusCredit } from '../ledger/totals';

export interface PnlReport {
  period: Period;
  revenue: {
    tuition: Tiyin;
    total: Tiyin;
  };
  expenses: {
    salaries: Tiyin;
    rent: Tiyin;
    utilities: Tiyin;
    marketing: Tiyin;
    loan_interest: Tiyin;
    total: Tiyin;
  };
  netProfit: Tiyin;
}

export async function profitAndLoss(period: Period): Promise<PnlReport> {
  assertPeriod(period);
  const rows = (await loadTotals({ period })).filter((row) => !row.closing);

  // Daromad — kredit hisob: (credit − debit). Xarajat — debet hisob: (debit − credit).
  const tuition = sumCreditMinusDebit(rows, (r) => r.accountCode === A.OQUV_DAROMADI);
  const expenseOf = (code: string) => sumDebitMinusCredit(rows, (r) => r.accountCode === code);

  const salaries = expenseOf(A.ISH_HAQI_XARAJATI);
  const rent = expenseOf(A.IJARA);
  const utilities = expenseOf(A.KOMMUNAL);
  const marketing = expenseOf(A.MARKETING);
  const loanInterest = expenseOf(A.KREDIT_FOIZI);

  const revenueTotal = tuition;
  const expenseTotal = salaries + rent + utilities + marketing + loanInterest;

  return {
    period,
    revenue: { tuition, total: revenueTotal },
    expenses: {
      salaries,
      rent,
      utilities,
      marketing,
      loan_interest: loanInterest,
      total: expenseTotal,
    },
    netProfit: revenueTotal - expenseTotal,
  };
}
