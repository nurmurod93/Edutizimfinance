/**
 * `npm run seed` — 36 oylik (2023-01 … 2025-12) realistik ma'lumot.
 *
 * DETERMINISTIK: barcha tasodifiylik mulberry32 PRNG'dan chiqadi, seed qiymati
 * konsolga yoziladi va `--seed=N` bilan o'zgartiriladi. Bir xil seed → bir xil baza.
 *
 * Oy ichidagi tartib (texnik topshiriq 9-bo'limi, qat'iy):
 *   1–5  o'quvchi to'lovlari          (6.1)
 *   5    o'tgan oy ish haqi to'lovi   (6.4)
 *   5    ijara                        (6.5)
 *   10   kommunal                     (6.5)
 *   15   marketing                    (6.5)
 *   20   kredit to'lovi               (6.9)
 *   oxirgi kun: inkassatsiya          (6.6)
 *   oxirgi kun: daromadni tan olish   (6.2)
 *   oxirgi kun: chiqib ketganlarga qaytarish (6.11)
 *   oxirgi kun: ish haqi accrual      (6.3)
 *   oxirgi kun: closing entry         (6.12) — oyning eng oxirgi yozuvi
 */

import { A } from '../domain/accounts';
import { formatSum, mulDiv, soms, type Tiyin } from '../domain/money';
import { parsePeriod, periodEnd, periodRange, utcDate, type Period } from '../domain/period';
import type { JournalEntryInput } from '../domain/types';
import { ensureIndexes } from '../db/indexes';
import { connectMongo, disconnectMongo, mongoUrl } from '../db/mongo';
import { closeMonth } from '../ledger/close';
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
import { postEntries } from '../ledger/post';
import { formatReconcileReport, runReconcile } from '../ledger/reconcile';
import { Employee } from '../models/Employee';
import { Enrollment, type EnrollmentDoc } from '../models/Enrollment';
import { Investor } from '../models/Investor';
import { JournalEntry } from '../models/JournalEntry';
import { Loan } from '../models/Loan';
import { Student, type StudentDoc } from '../models/Student';

// ─── Sozlamalar ──────────────────────────────────────────────────────────────
const FROM: Period = '2023-01';
const TO: Period = '2025-12';
const STUDENT_COUNT = 520;
const EMPLOYEE_COUNT = 22;
const BASE_FEE_SUMS = 600_000; // bazaviy oylik to'lov, so'm
const LOAN_RATE_PERCENT = 18; // yillik
const LOAN_MONTHLY_PAYMENT = soms(12_000_000);
const DEFAULT_SEED = 20260817;

// ─── Deterministik PRNG ──────────────────────────────────────────────────────
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seedArg = process.argv.find((arg) => arg.startsWith('--seed='));
const SEED = seedArg ? Number(seedArg.slice('--seed='.length)) : DEFAULT_SEED;
if (!Number.isSafeInteger(SEED)) throw new Error(`--seed butun son bo'lishi kerak: ${seedArg}`);

const rand = mulberry32(SEED);
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const chance = (probability: number) => rand() < probability;
const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
/** [min..max] oralig'ida `step` so'mga karrali tasodifiy summa, tiyinda. */
const randSoms = (min: number, max: number, step = 1_000): Tiyin =>
  soms(randInt(Math.ceil(min / step), Math.floor(max / step)) * step);

function pickDistinct<T>(items: readonly T[], count: number): T[] {
  const pool = [...items];
  const chosen: T[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    chosen.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  }
  return chosen;
}

const FIRST_NAMES = [
  'Aziz', 'Dilnoza', 'Jasur', 'Malika', 'Sardor', 'Nilufar', 'Bekzod', 'Zilola',
  'Otabek', 'Shahnoza', 'Rustam', 'Gulnora', 'Akmal', 'Sevara', 'Doniyor', 'Kamola',
  "Ulug'bek", 'Feruza', 'Sanjar', 'Mohira', 'Temur', 'Nodira', 'Alisher', 'Zebo',
];
const LAST_NAMES = [
  'Karimov', 'Yusupov', 'Rahimov', 'Toshev', 'Ergashev', 'Nazarov', 'Qodirov',
  'Saidov', 'Aliyev', 'Ismoilov', 'Tursunov', 'Xolmatov', 'Jo\'rayev', 'Mirzayev',
];
const randomName = () => `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;

// ─── Seed holati ─────────────────────────────────────────────────────────────
interface SeedStudent {
  id: string;
  name: string;
  baseFee: Tiyin;
  discountPercent: number;
  monthlyFee: Tiyin;
  paysQuarterly: boolean;
  /** 0 dan katta bo'lsa — ba'zi oylarda to'lamaydi. */
  skipChance: number;
  joinedIndex: number;
  /** Oxirgi qoplangan oy indeksi (null — hali to'lamagan). */
  coveredThrough: number | null;
  /** Ishlatilmagan oldindan to'lov, tiyin (= 2000 hisobidagi shu o'quvchi ulushi). */
  prepaid: Tiyin;
  firstPaymentDone: boolean;
  leftIndex?: number;
}

let studentCounter = 0;
function createStudent(joinedIndex: number): SeedStudent {
  studentCounter++;
  const baseFee = randSoms(BASE_FEE_SUMS * 0.8, BASE_FEE_SUMS * 1.2, 5_000); // ±20%
  const discountPercent = chance(0.15) ? randInt(10, 30) : 0; // ~15% chegirmali
  return {
    id: `st-${String(studentCounter).padStart(4, '0')}`,
    name: randomName(),
    baseFee,
    discountPercent,
    // Chegirma NET metodda: kontra-daromad hisobi ochilmaydi, shunchaki kamroq summa.
    monthlyFee: mulDiv(baseFee, 100 - discountPercent, 100),
    paysQuarterly: chance(0.25), // ~25% har 3 oyda oldindan to'laydi
    skipChance: chance(0.08) ? 0.15 : 0, // ~8% ba'zi oylarda to'lamaydi
    joinedIndex,
    coveredThrough: null,
    prepaid: 0,
    firstPaymentDone: false,
  };
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  await connectMongo();
  console.log(`Baza: ${mongoUrl()}`);
  console.log(`PRNG seed: ${SEED}   (o'zgartirish: npm run seed -- --seed=123)`);

  // Barcha collection'lar tozalanadi.
  await Promise.all([
    JournalEntry.collection.deleteMany({}),
    Student.collection.deleteMany({}),
    Enrollment.collection.deleteMany({}),
    Employee.collection.deleteMany({}),
    Investor.collection.deleteMany({}),
    Loan.collection.deleteMany({}),
  ]);
  await ensureIndexes();

  const periods = periodRange(FROM, TO);

  // ── Xodimlar ───────────────────────────────────────────────────────────────
  const ROLES = ['O\'qituvchi', 'Administrator', 'Metodist', 'Marketolog'];
  const employees = Array.from({ length: EMPLOYEE_COUNT }, (_, i) => ({
    _id: `emp-${String(i + 1).padStart(2, '0')}`,
    name: randomName(),
    role: i < 16 ? ROLES[0] : pick(ROLES.slice(1)),
    monthlySalary: randSoms(3_000_000, 12_000_000, 100_000),
  }));
  await Employee.insertMany(employees);

  // ── Investorlar va kredit (ma'lumotnoma yozuvlari) ────────────────────────
  await Investor.insertMany([
    { _id: 'inv-1', name: 'Investor #1 — Rustam Qodirov', startDate: utcDate(2023, 1, 3) },
    { _id: 'inv-2', name: 'Investor #2 — Nilufar Ergasheva', startDate: utcDate(2023, 1, 3) },
  ]);
  await Loan.create({
    _id: 'loan-1',
    bank: 'Ipoteka Bank',
    principal: soms(200_000_000),
    annualRatePercent: LOAN_RATE_PERCENT,
    startDate: utcDate(2023, 4, 1),
    monthlyPayment: LOAN_MONTHLY_PAYMENT,
    paymentDay: 20,
  });

  // ── Jihoz xaridlari jadvali: 2023-01 da katta, keyin 2024/2025 da 1–2 marta ──
  const equipmentPlan: { index: number; day: number; amount: Tiyin; what: string }[] = [
    { index: 0, day: 5, amount: soms(240_000_000), what: 'sinf mebeli va kompyuterlar' },
  ];
  for (const year of [2024, 2025]) {
    const yearOffset = (year - 2023) * 12;
    for (const monthIndex of pickDistinct(
      Array.from({ length: 12 }, (_, m) => m),
      randInt(1, 2),
    )) {
      equipmentPlan.push({
        index: yearOffset + monthIndex,
        day: randInt(3, 25),
        amount: randSoms(15_000_000, 60_000_000, 500_000),
        what: pick(['qo\'shimcha mebel', 'noutbuklar', 'proyektor va ekran', 'konditsioner']),
      });
    }
  }

  // ── Boshlang'ich o'quvchilar ───────────────────────────────────────────────
  let active: SeedStudent[] = Array.from({ length: STUDENT_COUNT }, () => createStudent(0));
  const allStudents: SeedStudent[] = [...active];
  let joiners: SeedStudent[] = [];

  // ── Aylanma holat ──────────────────────────────────────────────────────────
  let cashBox: Tiyin = 0; // 1000-hisob qoldig'i (xotirada kuzatiladi)
  let loanRemaining: Tiyin = 0;
  let loanStarted = false;
  let pendingSalaries: { employeeId: string; amount: Tiyin }[] = [];
  const enrollmentDocs: EnrollmentDoc[] = [];

  console.log('');
  console.log('oy        entry   daromad            xarajat            sof foyda');
  console.log('─'.repeat(72));

  for (const [index, period] of periods.entries()) {
    const { year, month } = parsePeriod(period);
    const day = (d: number) => utcDate(year, month, d);
    const lastDay = periodEnd(period);
    const entries: JournalEntryInput[] = [];

    // Yangi kelganlar ro'yxatga qo'shiladi.
    active.push(...joiners);
    joiners = [];

    // ── Bir martalik hodisalar ───────────────────────────────────────────────
    if (period === '2023-01') {
      entries.push(
        investorContribution({
          date: day(3),
          amount: soms(500_000_000),
          investorId: 'inv-1',
          description: 'Investor #1 boshlang\'ich kapital',
        }),
        investorContribution({
          date: day(3),
          amount: soms(200_000_000),
          investorId: 'inv-2',
          description: 'Investor #2 boshlang\'ich kapital',
        }),
      );
    }
    if (period === '2024-04') {
      entries.push(
        investorContribution({
          date: day(10),
          amount: soms(150_000_000),
          investorId: 'inv-1',
          description: 'Investor #1 qo\'shimcha kapital',
        }),
      );
    }
    for (const item of equipmentPlan.filter((e) => e.index === index)) {
      entries.push(
        buyEquipment({ date: day(item.day), amount: item.amount, description: `Jihoz: ${item.what}` }),
      );
    }
    if (period === '2023-04') {
      loanRemaining = soms(200_000_000);
      loanStarted = true;
      entries.push(
        loanReceived({ date: day(1), amount: loanRemaining, loanId: 'loan-1', description: 'Ipoteka Bank krediti, yillik 18%' }),
      );
    }

    // ── 1) 1–5: o'quvchi to'lovlari (6.1) ────────────────────────────────────
    for (const student of active) {
      const needsPayment = student.coveredThrough === null || student.coveredThrough < index;
      if (!needsPayment) continue;
      // ~8% o'quvchi ba'zi oylarda to'lamaydi → o'sha oy enrollment ham, daromad ham yo'q.
      if (student.skipChance > 0 && chance(student.skipChance)) continue;

      // Birinchi to'lovda kvartal to'lovchilarga 1–3 oy beriladi: shunda kvartal
      // fazalari vaqt bo'yicha tarqaladi, hammasi bir oyda to'lab qo'ymaydi.
      const months = student.paysQuarterly ? (student.firstPaymentDone ? 3 : randInt(1, 3)) : 1;
      const amount = student.monthlyFee * months;
      const cashAccount = chance(0.4) ? A.KASSA : A.BANK; // ~40% naqd
      entries.push(
        studentPayment({
          date: day(randInt(1, 5)),
          amount,
          cashAccount,
          months,
          studentId: student.id,
          description: `${student.name} — ${months} oylik to'lov`,
        }),
      );
      if (cashAccount === A.KASSA) cashBox += amount;
      student.prepaid += amount;
      student.coveredThrough = index + months - 1;
      student.firstPaymentDone = true;
    }

    // ── 2) 5: o'tgan oy ish haqi to'lovi (6.4) ───────────────────────────────
    for (const pending of pendingSalaries) {
      entries.push(paySalary({ date: day(5), amount: pending.amount, employeeId: pending.employeeId }));
    }
    pendingSalaries = [];

    // ── 3–4) ijara / kommunal / marketing (6.5) ──────────────────────────────
    entries.push(payOverhead({ date: day(5), amount: soms(10_000_000), kind: 'rent' }));
    entries.push(payOverhead({ date: day(10), amount: randSoms(1_500_000, 3_000_000, 50_000), kind: 'utilities' }));
    entries.push(payOverhead({ date: day(15), amount: randSoms(3_000_000, 8_000_000, 100_000), kind: 'marketing' }));

    // ── 5) 20: kredit to'lovi (6.9) ──────────────────────────────────────────
    if (loanStarted && loanRemaining > 0) {
      // foiz = qoldiq × 18% / 12, butun tiyinda
      const interest = mulDiv(loanRemaining, LOAN_RATE_PERCENT, 1200);
      // oxirgi to'lovda qoldiqqa moslashtiriladi — qoldiq hech qachon manfiy bo'lmaydi
      const principal = Math.min(LOAN_MONTHLY_PAYMENT - interest, loanRemaining);
      entries.push(loanPayment({ date: day(20), principal, interest, loanId: 'loan-1' }));
      loanRemaining -= principal;
    }

    // ── 6) oxirgi kun: inkassatsiya (6.6) ────────────────────────────────────
    if (cashBox > 0) {
      const collected = mulDiv(cashBox, randInt(88, 92), 100); // kassadagi pulning ~90%
      if (collected > 0) {
        entries.push(collectCash({ date: lastDay, amount: collected }));
        cashBox -= collected;
      }
    }

    // ── 7) oxirgi kun: daromadni tan olish (6.2) ─────────────────────────────
    for (const student of active) {
      if (student.coveredThrough === null || student.coveredThrough < index) continue;
      entries.push(
        recognizeRevenue({
          date: lastDay,
          amount: student.monthlyFee,
          studentId: student.id,
          description: `${period} o'quv daromadi — ${student.name}`,
        }),
      );
      student.prepaid -= student.monthlyFee;
      enrollmentDocs.push({ studentId: student.id, period, amount: student.monthlyFee });
    }

    // ── 8) oxirgi kun: chiqib ketganlar, ishlatilmagan to'lov qaytariladi (6.11) ──
    const leavingCount = Math.round(active.length * (0.015 + rand() * 0.01)); // ~2%
    const leavers = pickDistinct(active, leavingCount);
    for (const student of leavers) {
      if (student.prepaid > 0) {
        entries.push(
          refundPrepayment({
            date: lastDay,
            amount: student.prepaid,
            cashAccount: A.BANK,
            studentId: student.id,
            description: `${student.name} kursni tashladi — ishlatilmagan to'lov qaytarildi`,
          }),
        );
        student.prepaid = 0;
      }
      student.leftIndex = index;
    }
    const leavingIds = new Set(leavers.map((s) => s.id));
    active = active.filter((s) => !leavingIds.has(s.id));
    // O'rniga yangilari keyingi oydan qo'shiladi.
    if (index + 1 < periods.length) {
      joiners = leavers.map(() => createStudent(index + 1));
      allStudents.push(...joiners);
    }

    // ── 9) oxirgi kun: ish haqi accrual (6.3) ────────────────────────────────
    for (const employee of employees) {
      entries.push(
        accrueSalary({
          date: lastDay,
          amount: employee.monthlySalary,
          employeeId: employee._id,
          description: `${period} ish haqi hisoblandi — ${employee.name}`,
        }),
      );
      pendingSalaries.push({ employeeId: employee._id, amount: employee.monthlySalary });
    }

    // ── Yozish, so'ng closing entry (6.12) — oyning eng oxirgi yozuvi ────────
    for (let i = 0; i < entries.length; i += 1_000) {
      await postEntries(entries.slice(i, i + 1_000));
    }
    const closed = await closeMonth(period);

    console.log(
      `${period}  ${String(entries.length + 1).padStart(5)}   ` +
        `${formatSum(closed.revenue).padStart(17)}  ${formatSum(closed.expenses).padStart(17)}  ` +
        `${formatSum(closed.netProfit).padStart(17)}`,
    );
  }

  // ── Ma'lumotnoma yozuvlari ────────────────────────────────────────────────
  const studentDocs: StudentDoc[] = allStudents.map((s) => ({
    _id: s.id,
    name: s.name,
    baseFee: s.baseFee,
    discountPercent: s.discountPercent,
    monthlyFee: s.monthlyFee,
    paysQuarterly: s.paysQuarterly,
    joinedPeriod: periods[s.joinedIndex] ?? TO,
    leftPeriod: s.leftIndex === undefined ? undefined : periods[s.leftIndex],
  }));
  await Student.insertMany(studentDocs);
  for (let i = 0; i < enrollmentDocs.length; i += 5_000) {
    await Enrollment.insertMany(enrollmentDocs.slice(i, i + 5_000));
  }

  const entryCount = await JournalEntry.estimatedDocumentCount();
  console.log('');
  console.log(
    `Yaratildi: ${entryCount} provodka · ${allStudents.length} o'quvchi (${active.length} aktiv) · ` +
      `${employees.length} xodim · ${enrollmentDocs.length} enrollment`,
  );
  console.log(`Kredit qoldig'i: ${formatSum(loanRemaining)} · kassa qoldig'i: ${formatSum(cashBox)}`);
  console.log(`Seed vaqti: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  console.log('');

  // Seed oxirida avtomatik reconcile.
  const report = await runReconcile();
  console.log(formatReconcileReport(report));
  process.exitCode = report.clean ? 0 : 1;

  await disconnectMongo();
}

main().catch(async (error) => {
  console.error('Seed bajarilmadi:', error);
  await disconnectMongo().catch(() => undefined);
  process.exit(1);
});
