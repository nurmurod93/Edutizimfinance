import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { parseUtcDate, periodEnd, type Period } from '../domain/period';
import { JournalEntry } from '../models/JournalEntry';
import { balanceSheet } from '../reports/balanceSheet';
import { cashFlow } from '../reports/cashFlow';
import { profitAllocation } from '../reports/profitAllocation';
import { profitAndLoss } from '../reports/pnl';

/** Noto'g'ri parametr — 400. Qolgan hamma xato 500 (hisobot assert'lari shu yerga tushadi). */
class BadRequest extends Error {}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function requirePeriod(req: Request): Period {
  const period = String(req.query.period ?? '');
  if (!PERIOD_RE.test(period)) {
    throw new BadRequest(`period 'YYYY-MM' formatida bo'lishi kerak, olindi: '${period}'`);
  }
  return period;
}

function requireAsOf(req: Request): Date {
  const asOf = String(req.query.asOf ?? '');
  try {
    return parseUtcDate(asOf);
  } catch {
    throw new BadRequest(`asOf 'YYYY-MM-DD' formatida bo'lishi kerak, olindi: '${asOf}'`);
  }
}

/** Har javobga meta.elapsedMs qo'shadi va xatoni toza JSON'ga aylantiradi. */
function handle(fn: (req: Request) => Promise<Record<string, unknown>>) {
  return async (req: Request, res: Response): Promise<void> => {
    const startedAt = process.hrtime.bigint();
    const elapsed = () => Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 100;
    try {
      const data = await fn(req);
      res.json({ ...data, meta: { elapsedMs: elapsed() } });
    } catch (error) {
      const status = error instanceof BadRequest ? 400 : 500;
      res.status(status).json({
        error: error instanceof Error ? error.message : String(error),
        meta: { elapsedMs: elapsed() },
      });
    }
  };
}

export const router: Router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

/** Frontend selektori uchun: mavjud oylar va har birining oxirgi kuni. */
router.get(
  '/api/periods',
  handle(async () => {
    const periods = ((await JournalEntry.distinct('period')) as Period[]).sort();
    return {
      periods: periods.map((period) => ({
        period,
        // Oxirgi kunni server hisoblaydi — brauzerda lokal timezone bilan
        // hisoblansa, oy chegarasida bir kunga surilib ketishi mumkin.
        lastDay: periodEnd(period).toISOString().slice(0, 10),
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
