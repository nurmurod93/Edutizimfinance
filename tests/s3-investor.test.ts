/**
 * Stsenariy 3 — Investor kapitali (10.3)
 *
 * 2026-01-05 da investor 500 000 000 so'm kiritdi.
 * Asosiy g'oya: kapital kiritilishi DAROMAD EMAS. U P&L'ga umuman tegmaydi,
 * pul oqimida esa 'financing' toifasiga tushadi.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { investorContribution } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

const KAPITAL = soms(500_000_000);

beforeAll(async () => {
  await setupTestDb('s3');

  // 6.7 — Dr 1010 (cf: financing) / Cr 3000
  await postEntry(
    investorContribution({
      date: utcDate(2026, 1, 5),
      amount: KAPITAL,
      investorId: 'inv-1',
    }),
  );

  // Yanvarda daromad ham, xarajat ham yo'q → yopiladigan narsa yo'q.
  const result = await closeMonth('2026-01');
  expect(result.entry).toBeNull();
});

afterAll(teardownTestDb);

describe('S3 — investor kapitali', () => {
  it('Yanvar P&L: daromad = 0', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.revenue.total).toBe(0);
  });

  it('Yanvar P&L: sof foyda = 0', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.expenses.total).toBe(0);
    expect(pnl.netProfit).toBe(0);
  });

  it('31-yanvar balans: jami kapital = 500 000 000 so\'m', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.equity.investorCapital).toBe(KAPITAL);
    expect(bs.equity.retainedEarnings).toBe(0);
    expect(bs.equity.currentPeriodEarnings).toBe(0);
    expect(bs.equity.total).toBe(KAPITAL);
    expect(bs.assets.total).toBe(KAPITAL);
    expect(bs.check).toBe(0);
  });

  it('Yanvar CF: financing kirim = 500 000 000 so\'m', async () => {
    const cf = await cashFlow('2026-01');
    expect(cf.financing.inflows.capital_contribution).toBe(KAPITAL);
    expect(cf.financing.net).toBe(KAPITAL);
    expect(cf.netChange).toBe(KAPITAL);
    expect(cf.closing).toBe(KAPITAL);
  });

  it('Yanvar CF: operating = 0', async () => {
    const cf = await cashFlow('2026-01');
    expect(cf.operating.net).toBe(0);
    expect(cf.operating.inflows).toEqual({});
    expect(cf.operating.outflows).toEqual({});
    expect(cf.investing.net).toBe(0);
  });

  it('3900 ga tegilmagan — kapital kiritish foyda emas', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.accounts[A.TAQSIMLANMAGAN_FOYDA].balance).toBe(0);
  });

  it('reconcile toza', expectReconcileClean);
});
