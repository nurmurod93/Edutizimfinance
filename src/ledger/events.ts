/**
 * Biznes hodisa → provodka. Bu fayl — texnik topshiriqning 6-bo'limi kod ko'rinishida.
 *
 * Har bir funksiya SOF (pure): provodkani quradi, DB'ga tegmaydi. Yozish uchun
 * `postEntry(...)` yoki (seed'da tezlik uchun) `postEntries([...])` ishlatiladi.
 * Sabab: sof funksiyani test qilish ham, minglab provodkani bitta insertMany bilan
 * yozish ham oson bo'ladi va validatsiya bitta joyda qoladi.
 *
 * Fayl oxirida har biriga bir qatorlik `record*` async o'ram bor — bitta hodisani
 * darhol yozish kerak bo'lganda ishlatiladi.
 */

import { A } from '../domain/accounts';
import { assertTiyin, type Tiyin } from '../domain/money';
import type { CfLabel, JournalEntryInput, JournalLine } from '../domain/types';
import { postEntry } from './post';

/** Naqd pul turadigan ikki hisob. */
export type CashAccount = typeof A.KASSA | typeof A.BANK;

/** Ustama xarajat turlari (6.5). */
export type OverheadKind = 'rent' | 'utilities' | 'marketing';

const OVERHEAD: Record<OverheadKind, { account: string; cfLabel: CfLabel; name: string }> = {
  rent: { account: A.IJARA, cfLabel: 'rent', name: 'Ijara' },
  utilities: { account: A.KOMMUNAL, cfLabel: 'utilities', name: 'Kommunal xarajat' },
  marketing: { account: A.MARKETING, cfLabel: 'marketing', name: 'Marketing' },
};

function assertPositive(amount: Tiyin, what: string): void {
  assertTiyin(amount, what);
  if (amount <= 0) throw new Error(`${what} musbat bo'lishi kerak, olindi: ${amount}`);
}

const cashName = (account: CashAccount) => (account === A.KASSA ? 'kassa' : 'bank');

// ─────────────────────────────────────────────────────────────────────────────
// 6.1  O'quvchi to'lovi (naqd yoki bank), N oyga
//      Dr 1000/1010  summa   cf: operating / student_payments
//          Cr 2000   summa
//      Chegirma NET metodda: bu yerga chegirmadan KEYINGI summa keladi,
//      kontra-daromad hisobi ochilmaydi.
// ─────────────────────────────────────────────────────────────────────────────
export function studentPayment(p: {
  date: Date;
  amount: Tiyin;
  cashAccount: CashAccount;
  studentId?: string;
  months?: number;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'o\'quvchi to\'lovi');
  return {
    date: p.date,
    sourceType: 'student_payment',
    sourceId: p.studentId,
    description:
      p.description ??
      `O'quvchi to'lovi (${cashName(p.cashAccount)})${p.months ? `, ${p.months} oyga` : ''}`,
    lines: [
      {
        accountCode: p.cashAccount,
        debit: p.amount,
        credit: 0,
        cf: 'operating',
        cfLabel: 'student_payments',
      },
      { accountCode: A.OLDINDAN_TOLOV, debit: 0, credit: p.amount },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.2  Oy oxiri — daromadni tan olish
//      Dr 2000  shu oy ulushi
//          Cr 4000  shu oy ulushi
//      Pul harakati yo'q: pul allaqachon 6.1 da kelgan, endi u "ishlab olindi".
// ─────────────────────────────────────────────────────────────────────────────
export function recognizeRevenue(p: {
  date: Date;
  amount: Tiyin;
  studentId?: string;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'tan olinadigan daromad');
  return {
    date: p.date,
    sourceType: 'revenue_recognition',
    sourceId: p.studentId,
    description: p.description ?? 'Oylik o\'quv daromadini tan olish',
    lines: [
      { accountCode: A.OLDINDAN_TOLOV, debit: p.amount, credit: 0 },
      { accountCode: A.OQUV_DAROMADI, debit: 0, credit: p.amount },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.3  Oy oxiri — ish haqini hisoblash (accrual)
//      Dr 5000  oylik summa
//          Cr 2100  oylik summa
//      Xarajat SHU oyga tushadi, pul esa keyingi oy chiqadi — foyda va pul
//      o'rtasidagi farqni aynan shu provodka hosil qiladi.
// ─────────────────────────────────────────────────────────────────────────────
export function accrueSalary(p: {
  date: Date;
  amount: Tiyin;
  employeeId?: string;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'hisoblangan ish haqi');
  return {
    date: p.date,
    sourceType: 'salary_accrual',
    sourceId: p.employeeId,
    description: p.description ?? 'Ish haqi hisoblandi (accrual)',
    lines: [
      { accountCode: A.ISH_HAQI_XARAJATI, debit: p.amount, credit: 0 },
      { accountCode: A.TOLANMAGAN_ISH_HAQI, debit: 0, credit: p.amount },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.4  Keyingi oy 5-sanasi — ish haqini to'lash
//      Dr 2100  summa
//          Cr 1010  summa   cf: operating / salaries
//      P&L'ga ta'siri YO'Q — xarajat o'tgan oyda tan olingan.
// ─────────────────────────────────────────────────────────────────────────────
export function paySalary(p: {
  date: Date;
  amount: Tiyin;
  cashAccount?: CashAccount;
  employeeId?: string;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'to\'lanadigan ish haqi');
  const cashAccount = p.cashAccount ?? A.BANK;
  return {
    date: p.date,
    sourceType: 'salary_payment',
    sourceId: p.employeeId,
    description: p.description ?? 'Ish haqi to\'landi',
    lines: [
      { accountCode: A.TOLANMAGAN_ISH_HAQI, debit: p.amount, credit: 0 },
      { accountCode: cashAccount, debit: 0, credit: p.amount, cf: 'operating', cfLabel: 'salaries' },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.5  Ijara / kommunal / marketing
//      Dr 5100/5200/5300  summa
//          Cr 1000/1010   summa   cf: operating / rent|utilities|marketing
// ─────────────────────────────────────────────────────────────────────────────
export function payOverhead(p: {
  date: Date;
  amount: Tiyin;
  kind: OverheadKind;
  cashAccount?: CashAccount;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'ustama xarajat');
  const cashAccount = p.cashAccount ?? A.BANK;
  const spec = OVERHEAD[p.kind];
  return {
    date: p.date,
    sourceType: 'overhead_payment',
    description: p.description ?? `${spec.name} to'landi`,
    lines: [
      { accountCode: spec.account, debit: p.amount, credit: 0 },
      {
        accountCode: cashAccount,
        debit: 0,
        credit: p.amount,
        cf: 'operating',
        cfLabel: spec.cfLabel,
      },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.6  Inkassatsiya (kassadan bankka)
//      Dr 1010  summa  cf: transfer / collection
//          Cr 1000  summa  cf: transfer / collection
//      Ikkala line ham cash → ikkalasi ham cf talab qiladi. 'transfer' hisobotda
//      ko'rsatilmaydi va oylik nettosi 0 ekani reconcile'da tekshiriladi.
// ─────────────────────────────────────────────────────────────────────────────
export function collectCash(p: {
  date: Date;
  amount: Tiyin;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'inkassatsiya summasi');
  return {
    date: p.date,
    sourceType: 'cash_collection',
    description: p.description ?? 'Inkassatsiya: kassadan bankka',
    lines: [
      { accountCode: A.BANK, debit: p.amount, credit: 0, cf: 'transfer', cfLabel: 'collection' },
      { accountCode: A.KASSA, debit: 0, credit: p.amount, cf: 'transfer', cfLabel: 'collection' },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.7  Investor kapitali
//      Dr 1010  summa  cf: financing / capital_contribution
//          Cr 3000  summa
//      P&L'ga ta'siri YO'Q: bu daromad emas, egalik ulushi.
// ─────────────────────────────────────────────────────────────────────────────
export function investorContribution(p: {
  date: Date;
  amount: Tiyin;
  investorId?: string;
  cashAccount?: CashAccount;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'investor kapitali');
  const cashAccount = p.cashAccount ?? A.BANK;
  return {
    date: p.date,
    sourceType: 'capital_contribution',
    sourceId: p.investorId,
    description: p.description ?? 'Investor kapital kiritdi',
    lines: [
      {
        accountCode: cashAccount,
        debit: p.amount,
        credit: 0,
        cf: 'financing',
        cfLabel: 'capital_contribution',
      },
      { accountCode: A.INVESTOR_KAPITALI, debit: 0, credit: p.amount },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.8  Kredit olish
//      Dr 1010  summa  cf: financing / loan_received
//          Cr 2200  summa
// ─────────────────────────────────────────────────────────────────────────────
export function loanReceived(p: {
  date: Date;
  amount: Tiyin;
  loanId?: string;
  cashAccount?: CashAccount;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'kredit summasi');
  const cashAccount = p.cashAccount ?? A.BANK;
  return {
    date: p.date,
    sourceType: 'loan_received',
    sourceId: p.loanId,
    description: p.description ?? 'Bank krediti olindi',
    lines: [
      {
        accountCode: cashAccount,
        debit: p.amount,
        credit: 0,
        cf: 'financing',
        cfLabel: 'loan_received',
      },
      { accountCode: A.BANK_KREDITI, debit: 0, credit: p.amount },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.9  Kredit to'lovi — BITTA provodka, cash line ikkiga bo'linadi
//      Dr 2200  principal
//      Dr 5400  interest
//          Cr 1010  principal  cf: financing / loan_principal
//          Cr 1010  interest   cf: operating  / loan_interest
//      Nima uchun bo'linadi: asosiy qarzni to'lash — moliyaviy faoliyat (qarzni kamaytirish),
//      foiz esa — operatsion xarajat. Bitta 12 mln lik chiqimni bir toifaga yozish
//      pul oqimi hisobotini noto'g'ri qilardi.
// ─────────────────────────────────────────────────────────────────────────────
export function loanPayment(p: {
  date: Date;
  principal: Tiyin;
  interest: Tiyin;
  loanId?: string;
  cashAccount?: CashAccount;
  description?: string;
}): JournalEntryInput {
  assertTiyin(p.principal, 'asosiy qarz');
  assertTiyin(p.interest, 'kredit foizi');
  if (p.principal < 0 || p.interest < 0) throw new Error('Kredit to\'lovida manfiy summa bo\'lmaydi');
  if (p.principal + p.interest <= 0) throw new Error('Kredit to\'lovi 0 bo\'lishi mumkin emas');
  const cashAccount = p.cashAccount ?? A.BANK;

  // Nol summali line yozilmaydi (postEntry uni rad etadi), shuning uchun shartli quramiz.
  const lines: JournalLine[] = [];
  if (p.principal > 0) lines.push({ accountCode: A.BANK_KREDITI, debit: p.principal, credit: 0 });
  if (p.interest > 0) lines.push({ accountCode: A.KREDIT_FOIZI, debit: p.interest, credit: 0 });
  if (p.principal > 0) {
    lines.push({
      accountCode: cashAccount,
      debit: 0,
      credit: p.principal,
      cf: 'financing',
      cfLabel: 'loan_principal',
    });
  }
  if (p.interest > 0) {
    lines.push({
      accountCode: cashAccount,
      debit: 0,
      credit: p.interest,
      cf: 'operating',
      cfLabel: 'loan_interest',
    });
  }

  return {
    date: p.date,
    sourceType: 'loan_payment',
    sourceId: p.loanId,
    description: p.description ?? 'Kredit to\'lovi (asosiy qarz + foiz)',
    lines,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.10  Jihoz xaridi
//       Dr 1500  summa
//           Cr 1010  summa  cf: investing / equipment_purchase
//       Amortizatsiya hisoblanmaydi (doiradan tashqarida) — jihoz balansda
//       to'liq qiymatida turaveradi.
// ─────────────────────────────────────────────────────────────────────────────
export function buyEquipment(p: {
  date: Date;
  amount: Tiyin;
  cashAccount?: CashAccount;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'jihoz qiymati');
  const cashAccount = p.cashAccount ?? A.BANK;
  return {
    date: p.date,
    sourceType: 'equipment_purchase',
    description: p.description ?? 'Jihoz sotib olindi',
    lines: [
      { accountCode: A.ASOSIY_VOSITALAR, debit: p.amount, credit: 0 },
      {
        accountCode: cashAccount,
        debit: 0,
        credit: p.amount,
        cf: 'investing',
        cfLabel: 'equipment_purchase',
      },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.11  O'quvchi kursni tashladi — ishlatilmagan oldindan to'lov qaytariladi
//       Dr 2000  qolgan summa
//           Cr 1000/1010  qolgan summa  cf: operating / refund
//       Alternativa (qaytarmaslik → daromad tan olish, forfeiture) README'da
//       eslatilgan, lekin implement qilinmagan.
// ─────────────────────────────────────────────────────────────────────────────
export function refundPrepayment(p: {
  date: Date;
  amount: Tiyin;
  cashAccount?: CashAccount;
  studentId?: string;
  description?: string;
}): JournalEntryInput {
  assertPositive(p.amount, 'qaytariladigan summa');
  const cashAccount = p.cashAccount ?? A.BANK;
  return {
    date: p.date,
    sourceType: 'prepayment_refund',
    sourceId: p.studentId,
    description: p.description ?? 'Ishlatilmagan oldindan to\'lov qaytarildi',
    lines: [
      { accountCode: A.OLDINDAN_TOLOV, debit: p.amount, credit: 0 },
      { accountCode: cashAccount, debit: 0, credit: p.amount, cf: 'operating', cfLabel: 'refund' },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Bitta hodisani darhol yozish uchun qulay o'ramlar.
// ─────────────────────────────────────────────────────────────────────────────
type Params<F> = F extends (p: infer P) => JournalEntryInput ? P : never;

export const recordStudentPayment = (p: Params<typeof studentPayment>) =>
  postEntry(studentPayment(p));
export const recordRevenueRecognition = (p: Params<typeof recognizeRevenue>) =>
  postEntry(recognizeRevenue(p));
export const recordSalaryAccrual = (p: Params<typeof accrueSalary>) => postEntry(accrueSalary(p));
export const recordSalaryPayment = (p: Params<typeof paySalary>) => postEntry(paySalary(p));
export const recordOverhead = (p: Params<typeof payOverhead>) => postEntry(payOverhead(p));
export const recordCashCollection = (p: Params<typeof collectCash>) => postEntry(collectCash(p));
export const recordInvestorContribution = (p: Params<typeof investorContribution>) =>
  postEntry(investorContribution(p));
export const recordLoanReceived = (p: Params<typeof loanReceived>) => postEntry(loanReceived(p));
export const recordLoanPayment = (p: Params<typeof loanPayment>) => postEntry(loanPayment(p));
export const recordEquipmentPurchase = (p: Params<typeof buyEquipment>) =>
  postEntry(buyEquipment(p));
export const recordPrepaymentRefund = (p: Params<typeof refundPrepayment>) =>
  postEntry(refundPrepayment(p));
