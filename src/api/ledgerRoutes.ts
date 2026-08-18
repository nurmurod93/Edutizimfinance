/**
 * Ledger'ga TEGADIGAN amallar: biznes hodisalari, jurnal, storno, oy yopish.
 *
 * Ikkita qat'iy qoida bor va ikkalasi ham ataylab:
 *
 * 1. **Jurnal append-only.** `PUT`/`PATCH`/`DELETE /api/journal/:id` yo'q. Xato provodka
 *    STORNO (teskari provodka) bilan yopiladi — ikkalasi ham tarixda qoladi.
 * 2. **Yopilgan oy qulflangan.** Yopilgan oyga yangi provodka yozilsa, 3-tenglik
 *    (sof foyda = Δ3900) buziladi, chunki closing entry eski raqamlar bo'yicha yozilgan.
 *    Shuning uchun tartib: oyni qayta och → tuzat → qayta yop.
 */

import { Router } from 'express';
import { A, ACCOUNTS, CASH_ACCOUNTS } from '../domain/accounts';
import { periodOf } from '../domain/period';
import { closeMonth, isMonthClosed, reopenMonth } from '../ledger/close';
import {
  accrueSalary,
  buyEquipment,
  collectCash,
  investorContribution,
  loanPayment,
  loanReceived,
  payOverhead,
  paySalary,
  recognizeRevenue,
  refundPrepayment,
  studentPayment,
} from '../ledger/events';
import { postEntry } from '../ledger/post';
import { formatReconcileReport, runReconcile } from '../ledger/reconcile';
import { ReverseError, reverseEntry } from '../ledger/reverse';
import { JournalEntry } from '../models/JournalEntry';
import {
  Conflict,
  NotFound,
  body,
  date,
  handle,
  int,
  oneOf,
  periodParam,
  queryInt,
  str,
  tiyin,
} from './http';

export const ledgerRouter: Router = Router();

const optional = (source: Record<string, unknown>, field: string): string | undefined =>
  source[field] === undefined || source[field] === null || source[field] === ''
    ? undefined
    : str(source, field);

/** Yopilgan oyga provodka yozilmaydi. */
async function assertPeriodOpen(when: Date): Promise<void> {
  const period = periodOf(when);
  if (await isMonthClosed(period)) {
    throw new Conflict(
      `${period} oyi yopilgan — unga yangi provodka yozib bo'lmaydi. ` +
        `Avval oyni qayta oching (DELETE /api/periods/${period}/close), tuzating, so'ng qayta yoping.`,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hisoblar rejasi — UI'dagi filtr va formalar uchun
// ─────────────────────────────────────────────────────────────────────────────
ledgerRouter.get(
  '/api/accounts',
  handle(async () => ({
    accounts: ACCOUNTS.map((account) => ({
      ...account,
      isCash: (CASH_ACCOUNTS as readonly string[]).includes(account.code),
    })),
  })),
);

// ─────────────────────────────────────────────────────────────────────────────
// Jurnal — FAQAT o'qish va storno
// ─────────────────────────────────────────────────────────────────────────────
ledgerRouter.get(
  '/api/journal',
  handle(async (req) => {
    const filter: Record<string, unknown> = {};
    if (req.query.period) filter.period = periodParam(String(req.query.period));
    if (req.query.entryType) filter.entryType = oneOf({ v: req.query.entryType }, 'v', ['business', 'closing'] as const);
    if (req.query.sourceType) filter.sourceType = String(req.query.sourceType);
    if (req.query.sourceId) filter.sourceId = String(req.query.sourceId);
    if (req.query.account) filter['lines.accountCode'] = String(req.query.account);
    if (req.query.q) filter.description = { $regex: String(req.query.q), $options: 'i' };

    const limit = queryInt(req, 'limit', 50, 200);
    const skip = queryInt(req, 'skip', 0, 1_000_000);

    const [rows, total] = await Promise.all([
      JournalEntry.find(filter).sort({ date: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      JournalEntry.countDocuments(filter),
    ]);

    // Qaysilari allaqachon storno qilingan — bitta qo'shimcha so'rov bilan.
    const ids = rows.map((row) => String(row._id));
    const reversals = await JournalEntry.find({ reversalOf: { $in: ids } }, { reversalOf: 1 }).lean();
    const reversed = new Set(reversals.map((r) => r.reversalOf));

    return {
      items: rows.map((row) => ({
        ...row,
        _id: String(row._id),
        date: row.date.toISOString().slice(0, 10),
        totalDebit: row.lines.reduce((acc, line) => acc + line.debit, 0),
        reversed: reversed.has(String(row._id)),
      })),
      total,
      limit,
      skip,
    };
  }),
);

ledgerRouter.get(
  '/api/journal/:id',
  handle(async (req) => {
    const entry = await JournalEntry.findById(req.params.id).lean().catch(() => null);
    if (!entry) throw new NotFound(`Provodka topilmadi: ${req.params.id}`);
    const reversal = await JournalEntry.findOne({ reversalOf: String(entry._id) }).lean();
    return {
      entry: { ...entry, _id: String(entry._id), date: entry.date.toISOString().slice(0, 10) },
      reversedBy: reversal ? String(reversal._id) : null,
    };
  }),
);

/** Storno — provodkani teskari provodka bilan bekor qiladi (o'chirmaydi). */
ledgerRouter.post(
  '/api/journal/:id/reverse',
  handle(async (req) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const when = b.date === undefined ? undefined : date(b, 'date');

    const original = await JournalEntry.findById(req.params.id).lean().catch(() => null);
    if (!original) throw new NotFound(`Provodka topilmadi: ${req.params.id}`);
    await assertPeriodOpen(when ?? original.date);

    try {
      const result = await reverseEntry(req.params.id, when);
      return {
        reversal: { ...result.reversal, date: result.reversal.date.toISOString().slice(0, 10) },
        originalId: result.original._id,
      };
    } catch (error) {
      if (error instanceof ReverseError) throw new Conflict(error.message);
      throw error;
    }
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Biznes hodisalari — har biri BITTA provodka yozadi (6-bo'lim).
// Summalar TIYINDA yuboriladi (1 so'm = 100 tiyin), sana 'YYYY-MM-DD'.
// ─────────────────────────────────────────────────────────────────────────────
type Body = Record<string, unknown>;

function event(path: string, build: (b: Body, when: Date) => Parameters<typeof postEntry>[0]) {
  ledgerRouter.post(
    path,
    handle(async (req) => {
      const b = body(req);
      const when = date(b, 'date');
      await assertPeriodOpen(when);
      const entry = await postEntry(build(b, when));
      return { entry: { ...entry, date: entry.date.toISOString().slice(0, 10) } };
    }),
  );
}

// 6.1 — o'quvchi to'lovi
event('/api/events/student-payment', (b, when) =>
  studentPayment({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    months: b.months === undefined ? undefined : int(b, 'months', 1, 24),
    studentId: optional(b, 'studentId'),
    description: optional(b, 'description'),
  }),
);

// 6.2 — daromadni tan olish
event('/api/events/revenue-recognition', (b, when) =>
  recognizeRevenue({
    date: when,
    amount: tiyin(b, 'amount'),
    studentId: optional(b, 'studentId'),
    description: optional(b, 'description'),
  }),
);

// 6.3 — ish haqi accrual
event('/api/events/salary-accrual', (b, when) =>
  accrueSalary({
    date: when,
    amount: tiyin(b, 'amount'),
    employeeId: optional(b, 'employeeId'),
    description: optional(b, 'description'),
  }),
);

// 6.4 — ish haqi to'lovi
event('/api/events/salary-payment', (b, when) =>
  paySalary({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    employeeId: optional(b, 'employeeId'),
    description: optional(b, 'description'),
  }),
);

// 6.5 — ijara / kommunal / marketing
event('/api/events/overhead', (b, when) =>
  payOverhead({
    date: when,
    amount: tiyin(b, 'amount'),
    kind: oneOf(b, 'kind', ['rent', 'utilities', 'marketing'] as const),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    description: optional(b, 'description'),
  }),
);

// 6.6 — inkassatsiya
event('/api/events/cash-collection', (b, when) =>
  collectCash({
    date: when,
    amount: tiyin(b, 'amount'),
    description: optional(b, 'description'),
  }),
);

// 6.7 — investor kapitali
event('/api/events/capital-contribution', (b, when) =>
  investorContribution({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    investorId: optional(b, 'investorId'),
    description: optional(b, 'description'),
  }),
);

// 6.8 — kredit olish
event('/api/events/loan-received', (b, when) =>
  loanReceived({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    loanId: optional(b, 'loanId'),
    description: optional(b, 'description'),
  }),
);

// 6.9 — kredit to'lovi (asosiy qarz + foiz)
event('/api/events/loan-payment', (b, when) =>
  loanPayment({
    date: when,
    principal: tiyin(b, 'principal', { allowZero: true }),
    interest: tiyin(b, 'interest', { allowZero: true }),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    loanId: optional(b, 'loanId'),
    description: optional(b, 'description'),
  }),
);

// 6.10 — jihoz xaridi
event('/api/events/equipment-purchase', (b, when) =>
  buyEquipment({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    description: optional(b, 'description'),
  }),
);

// 6.11 — ishlatilmagan oldindan to'lovni qaytarish
event('/api/events/prepayment-refund', (b, when) =>
  refundPrepayment({
    date: when,
    amount: tiyin(b, 'amount'),
    cashAccount: oneOf(b, 'cashAccount', CASH_ACCOUNTS, A.BANK),
    studentId: optional(b, 'studentId'),
    description: optional(b, 'description'),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Oy yopish / qayta ochish (6.12)
// ─────────────────────────────────────────────────────────────────────────────
ledgerRouter.post(
  '/api/periods/:period/close',
  handle(async (req) => {
    const period = periodParam(req.params.period);
    if (await isMonthClosed(period)) throw new Conflict(`${period} allaqachon yopilgan`);
    const result = await closeMonth(period);
    return {
      period,
      revenue: result.revenue,
      expenses: result.expenses,
      netProfit: result.netProfit,
      closed: result.entry !== null,
      note:
        result.entry === null
          ? 'Bu oyda daromad ham, xarajat ham yo\'q — yopiladigan narsa yo\'q, closing entry yozilmadi.'
          : undefined,
    };
  }),
);

ledgerRouter.delete(
  '/api/periods/:period/close',
  handle(async (req) => {
    const period = periodParam(req.params.period);
    const result = await reopenMonth(period);
    if (result.deleted === 0) throw new NotFound(`${period} yopilmagan — qayta ochish shart emas`);
    return {
      period,
      reopened: true,
      deletedClosingEntries: result.deleted,
      warning:
        'Oy ochiq turganda "sof foyda = Δ3900" tenglamasi bajarilmaydi — reconcile shu oyni ' +
        'farq deb ko\'rsatadi. Tuzatishdan keyin oyni qayta yoping.',
    };
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Reconcile — UI'da "ledger toza-yo'q" ko'rsatkichi uchun
// ─────────────────────────────────────────────────────────────────────────────
ledgerRouter.get(
  '/api/reconcile',
  handle(async () => {
    const report = await runReconcile();
    return { ...report, text: formatReconcileReport(report) };
  }),
);
