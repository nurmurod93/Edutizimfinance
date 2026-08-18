import { Router } from 'express';
import mongoose from 'mongoose';
import { periodEnd, type Period } from '../domain/period';
import { JournalEntry } from '../models/JournalEntry';
import { balanceSheet } from '../reports/balanceSheet';
import { cashFlow } from '../reports/cashFlow';
import { profitAllocation } from '../reports/profitAllocation';
import { profitAndLoss } from '../reports/pnl';
import { handle, requireAsOf, requirePeriod } from './http';
import { ledgerRouter } from './ledgerRoutes';
import { referenceRouter } from './referenceRoutes';

export const router: Router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

/** Frontend selektori uchun: mavjud oylar, oxirgi kuni va yopilgan-yopilmagani. */
router.get(
  '/api/periods',
  handle(async () => {
    const [periods, closed] = await Promise.all([
      JournalEntry.distinct('period') as Promise<Period[]>,
      JournalEntry.distinct('period', { entryType: 'closing' }) as Promise<Period[]>,
    ]);
    const closedSet = new Set(closed);
    return {
      periods: periods.sort().map((period) => ({
        period,
        // Oxirgi kunni server hisoblaydi — brauzerda lokal timezone bilan
        // hisoblansa, oy chegarasida bir kunga surilib ketishi mumkin.
        lastDay: periodEnd(period).toISOString().slice(0, 10),
        closed: closedSet.has(period),
      })),
    };
  }),
);

router.get(
  '/api/reports/pnl',
  handle(async (req) => ({ ...(await profitAndLoss(requirePeriod(req))) })),
);

router.get(
  '/api/reports/cash-flow',
  handle(async (req) => ({ ...(await cashFlow(requirePeriod(req))) })),
);

router.get(
  '/api/reports/balance-sheet',
  handle(async (req) => ({ ...(await balanceSheet(requireAsOf(req))) })),
);

/**
 * 11-bo'limdagi majburiy ro'yxatdan tashqari: DECISIONS.md dagi investor ulushi
 * qarorining ishlaydigan ko'rinishi. Provodka yozmaydi.
 */
router.get(
  '/api/reports/profit-allocation',
  handle(async (req) => ({ ...(await profitAllocation(requirePeriod(req))) })),
);

// Ledger amallari (hodisalar, jurnal, storno, oy yopish) va ma'lumotnoma CRUD'lari.
router.use(ledgerRouter);
router.use(referenceRouter);
