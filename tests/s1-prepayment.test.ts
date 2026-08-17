/**
 * Stsenariy 1 — Oldindan to'lov (10.1)
 *
 * 2026-01-10 da o'quvchi 1 800 000 so'm to'ladi: yanvar/fevral/mart, oyiga 600 000.
 * Tekshiriladigan asosiy g'oya: PUL bir oyda keladi, DAROMAD esa uch oyga bo'linadi.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { recognizeRevenue, studentPayment } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

const OYLIK = soms(600_000);
const JAMI = soms(1_800_000);

beforeAll(async () => {
  await setupTestDb('s1');

  // 6.1 — to'lov: Dr 1010 / Cr 2000
  await postEntry(
    studentPayment({
      date: utcDate(2026, 1, 10),
      amount: JAMI,
      cashAccount: A.BANK,
      months: 3,
      studentId: 'st-1',
    }),
  );

  // 6.2 — har oy oxirida shu oy ulushini tan olish: Dr 2000 / Cr 4000
  await postEntry(recognizeRevenue({ date: utcDate(2026, 1, 31), amount: OYLIK, studentId: 'st-1' }));
  await closeMonth('2026-01');

  await postEntry(recognizeRevenue({ date: utcDate(2026, 2, 28), amount: OYLIK, studentId: 'st-1' }));
  await closeMonth('2026-02');

  await postEntry(recognizeRevenue({ date: utcDate(2026, 3, 31), amount: OYLIK, studentId: 'st-1' }));
  await closeMonth('2026-03');
});

afterAll(teardownTestDb);

describe('S1 — oldindan to\'lov', () => {
  it('Yanvar P&L: daromad = 600 000 so\'m (1 800 000 emas)', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.revenue.tuition).toBe(OYLIK);
    expect(pnl.revenue.total).toBe(OYLIK);
    expect(pnl.netProfit).toBe(OYLIK);
  });

  it('31-yanvar balans: 2000 (oldindan to\'lov) = 1 200 000 so\'m', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.liabilities.deferredRevenue).toBe(soms(1_200_000));
    expect(bs.accounts[A.OLDINDAN_TOLOV].balance).toBe(soms(1_200_000));
    expect(bs.check).toBe(0);
  });

  it('Yanvar CF: operating kirim = 1 800 000 so\'m (pul hammasi yanvarda kelgan)', async () => {
    const cf = await cashFlow('2026-01');
    expect(cf.operating.inflows.student_payments).toBe(JAMI);
    expect(cf.operating.net).toBe(JAMI);
    expect(cf.netChange).toBe(JAMI);
    expect(cf.opening).toBe(0);
    expect(cf.closing).toBe(JAMI);
  });

  it('31-mart balans: 2000 = 0 (oldindan to\'lov to\'liq ishlab olindi)', async () => {
    const bs = await balanceSheet(utcDate(2026, 3, 31));
    expect(bs.liabilities.deferredRevenue).toBe(0);
    expect(bs.check).toBe(0);
  });

  it('Yanvar–mart jami daromad = 1 800 000 so\'m', async () => {
    const months = ['2026-01', '2026-02', '2026-03'];
    let total = 0;
    for (const period of months) {
      const pnl = await profitAndLoss(period);
      expect(pnl.revenue.total).toBe(OYLIK);
      total += pnl.revenue.total;
    }
    expect(total).toBe(JAMI);
  });

  it('Fevral va martda pul harakati yo\'q, lekin daromad bor', async () => {
    const feb = await cashFlow('2026-02');
    expect(feb.netChange).toBe(0);
    expect(feb.opening).toBe(JAMI);
    expect(feb.closing).toBe(JAMI);
  });

  it('31-mart: taqsimlanmagan foyda = 1 800 000, tenglik saqlanadi', async () => {
    const bs = await balanceSheet(utcDate(2026, 3, 31));
    expect(bs.equity.retainedEarnings).toBe(JAMI);
    expect(bs.equity.currentPeriodEarnings).toBe(0); // mart yopilgan
    expect(bs.assets.total).toBe(bs.liabilities.total + bs.equity.total);
  });

  it('reconcile toza', expectReconcileClean);
});
