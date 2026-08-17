/**
 * Stsenariy 4 — Kredit (10.4)
 *
 * 2026-02-01: 200 000 000 so'm kredit olindi.
 * 2026-02-20: jami 12 000 000 to'lov — foiz 3 000 000, asosiy qarz 9 000 000.
 * Foiz summasi BERILGAN, 18% dan qayta hisoblanmaydi (oy oxiri accrued interest
 * doiradan tashqarida).
 *
 * Asosiy g'oya: bitta 12 mln lik chiqim IKKI toifaga bo'linadi —
 * asosiy qarz financing, foiz operating.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { loanPayment, loanReceived } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

const KREDIT = soms(200_000_000);
const FOIZ = soms(3_000_000);
const ASOSIY = soms(9_000_000);

beforeAll(async () => {
  await setupTestDb('s4');

  // 6.8 — Dr 1010 (cf: financing) / Cr 2200
  await postEntry(loanReceived({ date: utcDate(2026, 2, 1), amount: KREDIT, loanId: 'loan-1' }));

  // 6.9 — bitta provodka, cash line ikkiga bo'linadi
  await postEntry(
    loanPayment({
      date: utcDate(2026, 2, 20),
      principal: ASOSIY,
      interest: FOIZ,
      loanId: 'loan-1',
    }),
  );

  await closeMonth('2026-02');
});

afterAll(teardownTestDb);

describe('S4 — kredit', () => {
  it('Fevral P&L: kreditdan xarajat = 3 000 000 so\'m (faqat foiz)', async () => {
    const pnl = await profitAndLoss('2026-02');
    expect(pnl.expenses.loan_interest).toBe(FOIZ);
    expect(pnl.expenses.total).toBe(FOIZ);
    expect(pnl.netProfit).toBe(-FOIZ);
  });

  it('28-fevral balans: 2200 (kredit qoldig\'i) = 191 000 000 so\'m', async () => {
    const bs = await balanceSheet(utcDate(2026, 2, 28));
    expect(bs.liabilities.loanPrincipal).toBe(soms(191_000_000));
    expect(bs.accounts[A.BANK_KREDITI].balance).toBe(soms(191_000_000));
    expect(bs.check).toBe(0);
  });

  it('Fevral CF: financing netto = +191 000 000 so\'m (200 mln kirim − 9 mln asosiy qarz)', async () => {
    const cf = await cashFlow('2026-02');
    expect(cf.financing.inflows.loan_received).toBe(KREDIT);
    expect(cf.financing.outflows.loan_principal).toBe(ASOSIY);
    expect(cf.financing.net).toBe(soms(191_000_000));
  });

  it('Fevral CF: operating chiqim = 3 000 000 so\'m (foiz)', async () => {
    const cf = await cashFlow('2026-02');
    expect(cf.operating.outflows.loan_interest).toBe(FOIZ);
    expect(cf.operating.net).toBe(-FOIZ);
  });

  it('Pul qoldig\'i: 200 − 12 = 188 000 000 so\'m', async () => {
    const cf = await cashFlow('2026-02');
    expect(cf.netChange).toBe(soms(188_000_000));
    expect(cf.closing).toBe(soms(188_000_000));
    const bs = await balanceSheet(utcDate(2026, 2, 28));
    expect(bs.assets.bank).toBe(soms(188_000_000));
  });

  it('Kredit to\'lovi bitta balanslashgan provodka (4 ta line)', async () => {
    const entry = loanPayment({
      date: utcDate(2026, 2, 20),
      principal: ASOSIY,
      interest: FOIZ,
    });
    expect(entry.lines).toHaveLength(4);
    const debit = entry.lines.reduce((a, l) => a + l.debit, 0);
    const credit = entry.lines.reduce((a, l) => a + l.credit, 0);
    expect(debit).toBe(credit);
    expect(debit).toBe(soms(12_000_000));
  });

  it('reconcile toza', expectReconcileClean);
});
