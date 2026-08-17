/**
 * Stsenariy 2 — Ish haqi (10.2)
 *
 * Yanvar uchun 8 000 000 so'm hisoblanadi (31-yanvar), to'lov esa 2026-02-05 da.
 * Asosiy g'oya: XARAJAT yanvarda, PUL chiqimi fevralda. Ikkalasini bir-biriga
 * aralashtirmaslik uchun 2100 (to'lanmagan ish haqi) ko'prik bo'lib turadi.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { accrueSalary, paySalary } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

const OYLIK = soms(8_000_000);

beforeAll(async () => {
  await setupTestDb('s2');

  // 6.3 — oy oxiri accrual: Dr 5000 / Cr 2100 (pul harakati yo'q)
  await postEntry(accrueSalary({ date: utcDate(2026, 1, 31), amount: OYLIK, employeeId: 'emp-1' }));
  await closeMonth('2026-01');

  // 6.4 — keyingi oy 5-sanasi to'lov: Dr 2100 / Cr 1010 (P&L'ga ta'siri yo'q)
  await postEntry(paySalary({ date: utcDate(2026, 2, 5), amount: OYLIK, employeeId: 'emp-1' }));
  await closeMonth('2026-02');
});

afterAll(teardownTestDb);

describe('S2 — ish haqi', () => {
  it('Yanvar P&L: ish haqi xarajati = 8 000 000 so\'m', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.expenses.salaries).toBe(OYLIK);
    expect(pnl.expenses.total).toBe(OYLIK);
    expect(pnl.netProfit).toBe(-OYLIK);
  });

  it('31-yanvar balans: 2100 (to\'lanmagan ish haqi) = 8 000 000 so\'m', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.liabilities.accruedSalaries).toBe(OYLIK);
    expect(bs.accounts[A.TOLANMAGAN_ISH_HAQI].balance).toBe(OYLIK);
    expect(bs.check).toBe(0);
  });

  it('Yanvar CF: netChange = 0 (yanvarda pul umuman qimirlamagan)', async () => {
    const cf = await cashFlow('2026-01');
    expect(cf.netChange).toBe(0);
    expect(cf.operating.net).toBe(0);
    expect(cf.opening).toBe(0);
    expect(cf.closing).toBe(0);
  });

  it('Fevral P&L: shu ish haqidan xarajat = 0 (xarajat yanvarda tan olingan)', async () => {
    const pnl = await profitAndLoss('2026-02');
    expect(pnl.expenses.salaries).toBe(0);
    expect(pnl.expenses.total).toBe(0);
    expect(pnl.netProfit).toBe(0);
  });

  it('Fevral CF: operating chiqim = 8 000 000 so\'m', async () => {
    const cf = await cashFlow('2026-02');
    expect(cf.operating.outflows.salaries).toBe(OYLIK);
    expect(cf.operating.net).toBe(-OYLIK);
    expect(cf.netChange).toBe(-OYLIK);
  });

  it('28-fevral balans: 2100 = 0 (majburiyat yopildi)', async () => {
    const bs = await balanceSheet(utcDate(2026, 2, 28));
    expect(bs.liabilities.accruedSalaries).toBe(0);
    expect(bs.check).toBe(0);
  });

  it('Fevralda 3900 o\'zgarmaydi — to\'lov foydaga ta\'sir qilmaydi', async () => {
    const jan = await balanceSheet(utcDate(2026, 1, 31));
    const feb = await balanceSheet(utcDate(2026, 2, 28));
    expect(jan.equity.retainedEarnings).toBe(-OYLIK);
    expect(feb.equity.retainedEarnings).toBe(-OYLIK);
  });

  it('reconcile toza', expectReconcileClean);
});
