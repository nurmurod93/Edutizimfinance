/**
 * Ma'lumotnoma yozuvlari uchun CRUD: o'quvchi, xodim, investor, kredit, enrollment.
 *
 * Bu collection'lar LEDGER'GA TEGMAYDI — hisobotlar faqat journal_entries'dan hisoblanadi.
 * Ya'ni bu yerda yozuvni o'zgartirish yoki o'chirish hech qanday hisobot raqamini
 * o'zgartirmaydi. Aksincha, ledger'ga ta'sir qiladigan amallar `eventRoutes.ts` da.
 *
 * Har resurs uchun route'lar ochiq yozilgan (generic CRUD service yo'q) — har biri
 * qaysi maydonni qabul qilishini bir qarashda ko'rish uchun.
 */

import { Router } from 'express';
import { mulDiv } from '../domain/money';
import {
  Conflict,
  NotFound,
  bool,
  body,
  date,
  handle,
  int,
  periodParam,
  queryInt,
  str,
  tiyin,
} from './http';
import { Employee } from '../models/Employee';
import { Enrollment } from '../models/Enrollment';
import { Investor } from '../models/Investor';
import { JournalEntry } from '../models/JournalEntry';
import { Loan } from '../models/Loan';
import { Student } from '../models/Student';

export const referenceRouter: Router = Router();

/** Keyingi bo'sh id: st-0889, emp-23, inv-3 … */
async function nextId(
  model: { find: (f: unknown, p: unknown) => { lean: () => Promise<{ _id: unknown }[]> } },
  prefix: string,
  pad: number,
): Promise<string> {
  const docs = await model.find({}, { _id: 1 }).lean();
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const doc of docs) {
    const match = pattern.exec(String(doc._id));
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(pad, '0')}`;
}

/** Jurnalda shu yozuvga bog'langan provodka bo'lsa — o'chirishga ruxsat berilmaydi. */
async function guardReferences(id: string, what: string): Promise<void> {
  const count = await JournalEntry.countDocuments({ sourceId: id });
  if (count > 0) {
    throw new Conflict(
      `${what} o'chirilmaydi: jurnalda unga bog'langan ${count} ta provodka bor. ` +
        'Provodkalar tarixi saqlanishi kerak — yozuvni o\'chirish o\'rniga uni tahrirlang.',
    );
  }
}

const textFilter = (q: string) => (q ? { name: { $regex: q, $options: 'i' } } : {});

// ─────────────────────────────────────────────────────────────────────────────
// O'quvchilar
//   monthlyFee SERVERDA hisoblanadi: baseFee × (100 − chegirma) / 100 (net metod).
// ─────────────────────────────────────────────────────────────────────────────
referenceRouter.get(
  '/api/students',
  handle(async (req) => {
    const filter = {
      ...textFilter(String(req.query.q ?? '')),
      ...(req.query.active === 'true' ? { leftPeriod: { $exists: false } } : {}),
      ...(req.query.active === 'false' ? { leftPeriod: { $exists: true } } : {}),
    };
    const limit = queryInt(req, 'limit', 50);
    const skip = queryInt(req, 'skip', 0, 100_000);
    const [items, total] = await Promise.all([
      Student.find(filter).sort({ _id: 1 }).skip(skip).limit(limit).lean(),
      Student.countDocuments(filter),
    ]);
    return { items, total, limit, skip };
  }),
);

referenceRouter.get(
  '/api/students/:id',
  handle(async (req) => {
    const student = await Student.findById(req.params.id).lean();
    if (!student) throw new NotFound(`O'quvchi topilmadi: ${req.params.id}`);
    const entries = await JournalEntry.countDocuments({ sourceId: req.params.id });
    return { student, journalEntries: entries };
  }),
);

referenceRouter.post(
  '/api/students',
  handle(async (req) => {
    const b = body(req);
    const baseFee = tiyin(b, 'baseFee');
    const discountPercent = int(b, 'discountPercent', 0, 90, 0);
    const student = await Student.create({
      _id: (b.id as string) || (await nextId(Student as never, 'st', 4)),
      name: str(b, 'name'),
      baseFee,
      discountPercent,
      monthlyFee: mulDiv(baseFee, 100 - discountPercent, 100),
      paysQuarterly: bool(b, 'paysQuarterly', false),
      joinedPeriod: periodParam(str(b, 'joinedPeriod')),
    });
    return { student: student.toObject() };
  }),
);

referenceRouter.patch(
  '/api/students/:id',
  handle(async (req) => {
    const existing = await Student.findById(req.params.id);
    if (!existing) throw new NotFound(`O'quvchi topilmadi: ${req.params.id}`);
    const b = body(req);
    if (b.name !== undefined) existing.name = str(b, 'name');
    if (b.baseFee !== undefined) existing.baseFee = tiyin(b, 'baseFee');
    if (b.discountPercent !== undefined) existing.discountPercent = int(b, 'discountPercent', 0, 90);
    if (b.paysQuarterly !== undefined) existing.paysQuarterly = bool(b, 'paysQuarterly', false);
    if (b.joinedPeriod !== undefined) existing.joinedPeriod = periodParam(str(b, 'joinedPeriod'));
    if (b.leftPeriod !== undefined) {
      existing.leftPeriod = b.leftPeriod === null ? undefined : periodParam(str(b, 'leftPeriod'));
    }
    // Chegirma yoki bazaviy to'lov o'zgarsa — oylik to'lov qayta hisoblanadi.
    existing.monthlyFee = mulDiv(existing.baseFee, 100 - existing.discountPercent, 100);
    await existing.save();
    return { student: existing.toObject() };
  }),
);

referenceRouter.delete(
  '/api/students/:id',
  handle(async (req) => {
    await guardReferences(req.params.id, 'O\'quvchi');
    const result = await Student.findByIdAndDelete(req.params.id).lean();
    if (!result) throw new NotFound(`O'quvchi topilmadi: ${req.params.id}`);
    await Enrollment.deleteMany({ studentId: req.params.id });
    return { deleted: req.params.id };
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Xodimlar
// ─────────────────────────────────────────────────────────────────────────────
referenceRouter.get(
  '/api/employees',
  handle(async (req) => {
    const filter = textFilter(String(req.query.q ?? ''));
    const limit = queryInt(req, 'limit', 50);
    const skip = queryInt(req, 'skip', 0, 100_000);
    const [items, total] = await Promise.all([
      Employee.find(filter).sort({ _id: 1 }).skip(skip).limit(limit).lean(),
      Employee.countDocuments(filter),
    ]);
    return { items, total, limit, skip };
  }),
);

referenceRouter.get(
  '/api/employees/:id',
  handle(async (req) => {
    const employee = await Employee.findById(req.params.id).lean();
    if (!employee) throw new NotFound(`Xodim topilmadi: ${req.params.id}`);
    return { employee };
  }),
);

referenceRouter.post(
  '/api/employees',
  handle(async (req) => {
    const b = body(req);
    const employee = await Employee.create({
      _id: (b.id as string) || (await nextId(Employee as never, 'emp', 2)),
      name: str(b, 'name'),
      role: str(b, 'role'),
      monthlySalary: tiyin(b, 'monthlySalary'),
    });
    return { employee: employee.toObject() };
  }),
);

referenceRouter.patch(
  '/api/employees/:id',
  handle(async (req) => {
    const existing = await Employee.findById(req.params.id);
    if (!existing) throw new NotFound(`Xodim topilmadi: ${req.params.id}`);
    const b = body(req);
    if (b.name !== undefined) existing.name = str(b, 'name');
    if (b.role !== undefined) existing.role = str(b, 'role');
    if (b.monthlySalary !== undefined) existing.monthlySalary = tiyin(b, 'monthlySalary');
    await existing.save();
    return { employee: existing.toObject() };
  }),
);

referenceRouter.delete(
  '/api/employees/:id',
  handle(async (req) => {
    await guardReferences(req.params.id, 'Xodim');
    const result = await Employee.findByIdAndDelete(req.params.id).lean();
    if (!result) throw new NotFound(`Xodim topilmadi: ${req.params.id}`);
    return { deleted: req.params.id };
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Investorlar
// ─────────────────────────────────────────────────────────────────────────────
referenceRouter.get(
  '/api/investors',
  handle(async () => {
    const items = await Investor.find().sort({ _id: 1 }).lean();
    return { items, total: items.length };
  }),
);

referenceRouter.get(
  '/api/investors/:id',
  handle(async (req) => {
    const investor = await Investor.findById(req.params.id).lean();
    if (!investor) throw new NotFound(`Investor topilmadi: ${req.params.id}`);
    return { investor };
  }),
);

referenceRouter.post(
  '/api/investors',
  handle(async (req) => {
    const b = body(req);
    const investor = await Investor.create({
      _id: (b.id as string) || (await nextId(Investor as never, 'inv', 1)),
      name: str(b, 'name'),
      sharePercent: b.sharePercent === undefined ? undefined : int(b, 'sharePercent', 0, 100),
      startDate: date(b, 'startDate'),
    });
    return { investor: investor.toObject() };
  }),
);

referenceRouter.patch(
  '/api/investors/:id',
  handle(async (req) => {
    const existing = await Investor.findById(req.params.id);
    if (!existing) throw new NotFound(`Investor topilmadi: ${req.params.id}`);
    const b = body(req);
    if (b.name !== undefined) existing.name = str(b, 'name');
    if (b.sharePercent !== undefined) {
      existing.sharePercent = b.sharePercent === null ? undefined : int(b, 'sharePercent', 0, 100);
    }
    if (b.startDate !== undefined) existing.startDate = date(b, 'startDate');
    await existing.save();
    return { investor: existing.toObject() };
  }),
);

referenceRouter.delete(
  '/api/investors/:id',
  handle(async (req) => {
    await guardReferences(req.params.id, 'Investor');
    const result = await Investor.findByIdAndDelete(req.params.id).lean();
    if (!result) throw new NotFound(`Investor topilmadi: ${req.params.id}`);
    return { deleted: req.params.id };
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Kreditlar
// ─────────────────────────────────────────────────────────────────────────────
referenceRouter.get(
  '/api/loans',
  handle(async () => {
    const items = await Loan.find().sort({ _id: 1 }).lean();
    return { items, total: items.length };
  }),
);

referenceRouter.get(
  '/api/loans/:id',
  handle(async (req) => {
    const loan = await Loan.findById(req.params.id).lean();
    if (!loan) throw new NotFound(`Kredit topilmadi: ${req.params.id}`);
    return { loan };
  }),
);

referenceRouter.post(
  '/api/loans',
  handle(async (req) => {
    const b = body(req);
    const loan = await Loan.create({
      _id: (b.id as string) || (await nextId(Loan as never, 'loan', 1)),
      bank: str(b, 'bank'),
      principal: tiyin(b, 'principal'),
      annualRatePercent: int(b, 'annualRatePercent', 0, 200),
      startDate: date(b, 'startDate'),
      monthlyPayment: tiyin(b, 'monthlyPayment'),
      paymentDay: int(b, 'paymentDay', 1, 28),
    });
    return { loan: loan.toObject() };
  }),
);

referenceRouter.patch(
  '/api/loans/:id',
  handle(async (req) => {
    const existing = await Loan.findById(req.params.id);
    if (!existing) throw new NotFound(`Kredit topilmadi: ${req.params.id}`);
    const b = body(req);
    if (b.bank !== undefined) existing.bank = str(b, 'bank');
    if (b.principal !== undefined) existing.principal = tiyin(b, 'principal');
    if (b.annualRatePercent !== undefined) {
      existing.annualRatePercent = int(b, 'annualRatePercent', 0, 200);
    }
    if (b.startDate !== undefined) existing.startDate = date(b, 'startDate');
    if (b.monthlyPayment !== undefined) existing.monthlyPayment = tiyin(b, 'monthlyPayment');
    if (b.paymentDay !== undefined) existing.paymentDay = int(b, 'paymentDay', 1, 28);
    await existing.save();
    return { loan: existing.toObject() };
  }),
);

referenceRouter.delete(
  '/api/loans/:id',
  handle(async (req) => {
    await guardReferences(req.params.id, 'Kredit');
    const result = await Loan.findByIdAndDelete(req.params.id).lean();
    if (!result) throw new NotFound(`Kredit topilmadi: ${req.params.id}`);
    return { deleted: req.params.id };
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// Enrollment — o'quvchining bir oyga yozilishi.
// MUHIM: bu TAVSIFIY yozuv. Daromad `POST /api/events/revenue-recognition`
// bilan tan olinadi; enrollment yozuvi hisobot raqamlariga ta'sir qilmaydi.
// ─────────────────────────────────────────────────────────────────────────────
referenceRouter.get(
  '/api/enrollments',
  handle(async (req) => {
    const filter: Record<string, unknown> = {};
    if (req.query.period) filter.period = String(req.query.period);
    if (req.query.studentId) filter.studentId = String(req.query.studentId);
    const limit = queryInt(req, 'limit', 50);
    const skip = queryInt(req, 'skip', 0, 100_000);
    const [items, total] = await Promise.all([
      Enrollment.find(filter).sort({ period: 1, studentId: 1 }).skip(skip).limit(limit).lean(),
      Enrollment.countDocuments(filter),
    ]);
    return { items, total, limit, skip };
  }),
);

referenceRouter.post(
  '/api/enrollments',
  handle(async (req) => {
    const b = body(req);
    const enrollment = await Enrollment.create({
      studentId: str(b, 'studentId'),
      period: periodParam(str(b, 'period')),
      amount: tiyin(b, 'amount'),
    });
    return { enrollment: enrollment.toObject() };
  }),
);

referenceRouter.patch(
  '/api/enrollments/:id',
  handle(async (req) => {
    const existing = await Enrollment.findById(req.params.id);
    if (!existing) throw new NotFound(`Enrollment topilmadi: ${req.params.id}`);
    const b = body(req);
    if (b.amount !== undefined) existing.amount = tiyin(b, 'amount');
    if (b.period !== undefined) existing.period = periodParam(str(b, 'period'));
    if (b.studentId !== undefined) existing.studentId = str(b, 'studentId');
    await existing.save();
    return { enrollment: existing.toObject() };
  }),
);

referenceRouter.delete(
  '/api/enrollments/:id',
  handle(async (req) => {
    const result = await Enrollment.findByIdAndDelete(req.params.id).lean();
    if (!result) throw new NotFound(`Enrollment topilmadi: ${req.params.id}`);
    return { deleted: req.params.id };
  }),
);
