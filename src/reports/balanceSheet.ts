/**
 * Balans (Balance Sheet) — 7.4.
 *
 *   assets      = 1000 + 1010 + 1500
 *   liabilities = 2000 + 2100 + 2200
 *   equity      = 3000 + 3900 + currentPeriodEarnings
 *   currentPeriodEarnings = Σ(daromad) − Σ(xarajat)   (asOf sanaga, closing'lar bilan)
 *
 * Nima uchun currentPeriodEarnings kerak: yopilgan oy oxirida daromad/xarajat hisoblari
 * nolga tushgan bo'ladi va bu qiymat 0 chiqadi. Oy O'RTASIDAGI sanada esa hali yopilmagan
 * foyda daromad/xarajat hisoblarida turadi — uni kapitalga qo'shmasak, tenglik faqat
 * oy oxirlarida bajarilardi. Shu qo'shimcha bilan tenglik ISTALGAN sanada bajariladi.
 *
 * Tenglik "umid" emas, matematik natija: har provodkada Σdebit === Σcredit bo'lgani uchun
 *   (aktiv + xarajat) = (majburiyat + kapital + daromad)
 * ya'ni  aktiv = majburiyat + kapital + (daromad − xarajat).
 *
 * Bitta aggregation pass (balancesAsOf).
 */

import {
  A,
  ASSET_ACCOUNTS,
  EQUITY_ACCOUNTS,
  EXPENSE_ACCOUNTS,
  LIABILITY_ACCOUNTS,
  REVENUE_ACCOUNTS,
  accountName,
} from '../domain/accounts';
import type { Tiyin } from '../domain/money';
import { assertUtcMidnight } from '../domain/period';
import { balancesAsOf } from '../ledger/balances';

export interface BalanceSheetReport {
  asOf: string; // 'YYYY-MM-DD'
  assets: {
    cash: Tiyin;
    bank: Tiyin;
    fixedAssets: Tiyin;
    total: Tiyin;
  };
  liabilities: {
    deferredRevenue: Tiyin;
    accruedSalaries: Tiyin;
    loanPrincipal: Tiyin;
    total: Tiyin;
  };
  equity: {
    investorCapital: Tiyin;
    retainedEarnings: Tiyin;
    currentPeriodEarnings: Tiyin;
    total: Tiyin;
  };
  /** assets.total − (liabilities.total + equity.total). 0 BO'LISHI SHART. */
  check: Tiyin;
  /** Har bir hisobning qoldig'i — hisobotdagi har qatorni izohlab berish uchun. */
  accounts: Record<string, { name: string; balance: Tiyin }>;
}

export async function balanceSheet(asOf: Date): Promise<BalanceSheetReport> {
  assertUtcMidnight(asOf);
  const balances = await balancesAsOf(asOf);
  const at = (code: string) => balances.get(code) ?? 0;

  const cash = at(A.KASSA);
  const bank = at(A.BANK);
  const fixedAssets = at(A.ASOSIY_VOSITALAR);
  const assetsTotal = ASSET_ACCOUNTS.reduce((acc, code) => acc + at(code), 0);

  const deferredRevenue = at(A.OLDINDAN_TOLOV);
  const accruedSalaries = at(A.TOLANMAGAN_ISH_HAQI);
  const loanPrincipal = at(A.BANK_KREDITI);
  const liabilitiesTotal = LIABILITY_ACCOUNTS.reduce((acc, code) => acc + at(code), 0);

  const investorCapital = at(A.INVESTOR_KAPITALI);
  const retainedEarnings = at(A.TAQSIMLANMAGAN_FOYDA);

  // Hali yopilmagan (joriy) davr foydasi.
  const revenueBalance = REVENUE_ACCOUNTS.reduce((acc, code) => acc + at(code), 0);
  const expenseBalance = EXPENSE_ACCOUNTS.reduce((acc, code) => acc + at(code), 0);
  const currentPeriodEarnings = revenueBalance - expenseBalance;

  const equityTotal =
    EQUITY_ACCOUNTS.reduce((acc, code) => acc + at(code), 0) + currentPeriodEarnings;

  const accounts: Record<string, { name: string; balance: Tiyin }> = {};
  for (const [code, balance] of balances) {
    accounts[code] = { name: accountName(code), balance };
  }

  return {
    asOf: asOf.toISOString().slice(0, 10),
    assets: { cash, bank, fixedAssets, total: assetsTotal },
    liabilities: {
      deferredRevenue,
      accruedSalaries,
      loanPrincipal,
      total: liabilitiesTotal,
    },
    equity: {
      investorCapital,
      retainedEarnings,
      currentPeriodEarnings,
      total: equityTotal,
    },
    check: assetsTotal - (liabilitiesTotal + equityTotal),
    accounts,
  };
}
