/**
 * Stsenariy 5 — Jihoz (10.5)
 *
 * 2026-01-08 da 240 000 000 so'mlik jihoz sotib olindi.
 * Asosiy g'oya: jihoz XARAJAT EMAS — bu aktivning shakl o'zgarishi (pul → jihoz).
 * P&L'ga tegmaydi, pul oqimida 'investing' toifasiga tushadi.
 * Amortizatsiya hisoblanmaydi (doiradan tashqarida).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { buyEquipment } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

const JIHOZ = soms(240_000_000);

beforeAll(async () => {
  await setupTestDb('s5');

  // 6.10 — Dr 1500 / Cr 1010 (cf: investing)
  await postEntry(buyEquipment({ date: utcDate(2026, 1, 8), amount: JIHOZ }));

  // Daromad ham, xarajat ham yo'q → closing entry yozilmaydi.
  const result = await closeMonth('2026-01');
  expect(result.entry).toBeNull();
});

afterAll(teardownTestDb);

describe('S5 — jihoz xaridi', () => {
  it('Yanvar P&L: xarajat = 0 (jihoz xarajat emas)', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.expenses.total).toBe(0);
    expect(pnl.revenue.total).toBe(0);
    expect(pnl.netProfit).toBe(0);
  });

  it('31-yanvar balans: 1500 (asosiy vositalar) = 240 000 000 so\'m', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.assets.fixedAssets).toBe(JIHOZ);
    expect(bs.accounts[A.ASOSIY_VOSITALAR].balance).toBe(JIHOZ);
    expect(bs.check).toBe(0);
  });

  it('Yanvar CF: investing chiqim = 240 000 000 so\'m', async () => {
    const cf = await cashFlow('2026-01');
    expect(cf.investing.outflows.equipment_purchase).toBe(JIHOZ);
    expect(cf.investing.net).toBe(-JIHOZ);
    expect(cf.operating.net).toBe(0);
    expect(cf.financing.net).toBe(0);
    expect(cf.netChange).toBe(-JIHOZ);
  });

  it('Jami aktivlar o\'zgarmadi — faqat shakli o\'zgardi (pul → jihoz)', async () => {
    const bs = await balanceSheet(utcDate(2026, 1, 31));
    expect(bs.assets.bank).toBe(-JIHOZ); // bu testda boshqa manba yo'q
    expect(bs.assets.total).toBe(0);
    expect(bs.check).toBe(0);
  });

  it('reconcile toza', expectReconcileClean);
});
