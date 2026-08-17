/**
 * Reconcile testi (10.6)
 *
 * Kichik seed (3 oy) generatsiya qilinadi — barcha hodisa turlari qatnashadi —
 * so'ng uchala tenglik va olti invariant assert qilinadi. Oxirida ataylab
 * buzuq provodka yozishga urinib ko'riladi: u DB'ga tushmasligi kerak.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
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
} from '../src/ledger/events';
import { LedgerError, postEntry } from '../src/ledger/post';
import { formatReconcileReport, runReconcile, type ReconcileReport } from '../src/ledger/reconcile';
import { JournalEntry } from '../src/models/JournalEntry';
import { balanceSheet } from '../src/reports/balanceSheet';
import { cashFlow } from '../src/reports/cashFlow';
import { profitAndLoss } from '../src/reports/pnl';
import { setupTestDb, teardownTestDb } from './helpers/db';

const OYLIK = soms(600_000);
const CHORAK = soms(1_800_000); // 3 oyga oldindan
const IJARA = soms(10_000_000);
const XODIM_1 = soms(8_000_000);
const XODIM_2 = soms(5_000_000);

/** 5 ta o'quvchi: 2 tasi naqd to'laydi, 3 tasi bank orqali. */
const OQUVCHILAR = [
  { id: 'st-1', cash: A.KASSA },
  { id: 'st-2', cash: A.KASSA },
  { id: 'st-3', cash: A.BANK },
  { id: 'st-4', cash: A.BANK },
  { id: 'st-5', cash: A.BANK },
] as const;

let report: ReconcileReport;

beforeAll(async () => {
  await setupTestDb('reconcile');

  // ── 2026-01 ────────────────────────────────────────────────────────────────
  await postEntry(
    investorContribution({ date: utcDate(2026, 1, 3), amount: soms(300_000_000), investorId: 'inv-1' }),
  );
  await postEntry(buyEquipment({ date: utcDate(2026, 1, 5), amount: soms(50_000_000) }));
  for (const student of OQUVCHILAR) {
    await postEntry(
      studentPayment({
        date: utcDate(2026, 1, 5),
        amount: CHORAK,
        cashAccount: student.cash,
        months: 3,
        studentId: student.id,
      }),
    );
  }
  await postEntry(payOverhead({ date: utcDate(2026, 1, 5), amount: IJARA, kind: 'rent' }));
  await postEntry(payOverhead({ date: utcDate(2026, 1, 10), amount: soms(2_000_000), kind: 'utilities' }));
  await postEntry(payOverhead({ date: utcDate(2026, 1, 15), amount: soms(4_000_000), kind: 'marketing' }));
  // Kassadagi 2 × 1 800 000 bankka o'tkaziladi (6.6)
  await postEntry(collectCash({ date: utcDate(2026, 1, 31), amount: soms(3_600_000) }));
  for (const student of OQUVCHILAR) {
    await postEntry(recognizeRevenue({ date: utcDate(2026, 1, 31), amount: OYLIK, studentId: student.id }));
  }
  await postEntry(accrueSalary({ date: utcDate(2026, 1, 31), amount: XODIM_1, employeeId: 'emp-1' }));
  await postEntry(accrueSalary({ date: utcDate(2026, 1, 31), amount: XODIM_2, employeeId: 'emp-2' }));
  await closeMonth('2026-01');

  // ── 2026-02 ────────────────────────────────────────────────────────────────
  await postEntry(loanReceived({ date: utcDate(2026, 2, 1), amount: soms(100_000_000), loanId: 'loan-1' }));
  await postEntry(paySalary({ date: utcDate(2026, 2, 5), amount: XODIM_1, employeeId: 'emp-1' }));
  await postEntry(paySalary({ date: utcDate(2026, 2, 5), amount: XODIM_2, employeeId: 'emp-2' }));
  await postEntry(payOverhead({ date: utcDate(2026, 2, 5), amount: IJARA, kind: 'rent' }));
  await postEntry(
    loanPayment({
      date: utcDate(2026, 2, 20),
      principal: soms(9_000_000),
      interest: soms(1_500_000),
      loanId: 'loan-1',
    }),
  );
  for (const student of OQUVCHILAR) {
    await postEntry(recognizeRevenue({ date: utcDate(2026, 2, 28), amount: OYLIK, studentId: student.id }));
  }
  await postEntry(accrueSalary({ date: utcDate(2026, 2, 28), amount: XODIM_1, employeeId: 'emp-1' }));
  await postEntry(accrueSalary({ date: utcDate(2026, 2, 28), amount: XODIM_2, employeeId: 'emp-2' }));
  await closeMonth('2026-02');

  // ── 2026-03 ── st-5 kursni tashladi, mart ulushi qaytariladi (6.11) ────────
  await postEntry(paySalary({ date: utcDate(2026, 3, 5), amount: XODIM_1, employeeId: 'emp-1' }));
  await postEntry(paySalary({ date: utcDate(2026, 3, 5), amount: XODIM_2, employeeId: 'emp-2' }));
  await postEntry(payOverhead({ date: utcDate(2026, 3, 5), amount: IJARA, kind: 'rent' }));
  await postEntry(refundPrepayment({ date: utcDate(2026, 3, 10), amount: OYLIK, studentId: 'st-5' }));
  for (const student of OQUVCHILAR.filter((s) => s.id !== 'st-5')) {
    await postEntry(recognizeRevenue({ date: utcDate(2026, 3, 31), amount: OYLIK, studentId: student.id }));
  }
  await postEntry(accrueSalary({ date: utcDate(2026, 3, 31), amount: XODIM_1, employeeId: 'emp-1' }));
  await postEntry(accrueSalary({ date: utcDate(2026, 3, 31), amount: XODIM_2, employeeId: 'emp-2' }));
  await closeMonth('2026-03');

  report = await runReconcile();
});

afterAll(teardownTestDb);

describe('Reconcile — uchala tenglik', () => {
  it('natija toza', () => {
    expect(report.clean, `\n${formatReconcileReport(report)}\n`).toBe(true);
  });

  it('3 oy tekshirildi', () => {
    expect(report.periods).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(report.entryCount).toBeGreaterThan(30);
    expect(report.lineCount).toBeGreaterThan(60);
  });

  it('[1] Aktivlar = Majburiyatlar + Kapital — farq aynan 0', () => {
    const eq = report.equalities[0];
    expect(eq.checked).toBe(3);
    expect(eq.mismatches).toEqual([]);
    expect(eq.totalDiff).toBe(0);
  });

  it('[2] Pul oqimi bog\'lanishi — farq aynan 0', () => {
    const eq = report.equalities[1];
    expect(eq.checked).toBe(3);
    expect(eq.mismatches).toEqual([]);
    expect(eq.totalDiff).toBe(0);
  });

  it('[3] Sof foyda = Δ3900 — farq aynan 0', () => {
    const eq = report.equalities[2];
    expect(eq.checked).toBe(3);
    expect(eq.mismatches).toEqual([]);
    expect(eq.totalDiff).toBe(0);
  });

  it('oltala invariant bajarildi', () => {
    expect(report.invariants).toHaveLength(6);
    for (const invariant of report.invariants) {
      expect(invariant.ok, `${invariant.title}: ${invariant.violations.join('; ')}`).toBe(true);
    }
  });
});

describe('Reconcile — hisobotlar bir-biriga mos', () => {
  const periods = ['2026-01', '2026-02', '2026-03'] as const;
  const oxirgiKun = {
    '2026-01': utcDate(2026, 1, 31),
    '2026-02': utcDate(2026, 2, 28),
    '2026-03': utcDate(2026, 3, 31),
  } as const;

  it.each(periods)('%s: balans tenglamasi check = 0', async (period) => {
    const bs = await balanceSheet(oxirgiKun[period]);
    expect(bs.check).toBe(0);
  });

  it.each(periods)('%s: pul oqimi closing = balansdagi pul', async (period) => {
    const cf = await cashFlow(period);
    const bs = await balanceSheet(oxirgiKun[period]);
    expect(cf.closing).toBe(bs.assets.cash + bs.assets.bank);
    expect(cf.transfersNet).toBe(0);
  });

  it.each(periods)('%s: P&L sof foyda = 3900 o\'zgarishi', async (period) => {
    const pnl = await profitAndLoss(period);
    const eq3 = report.equalities[2];
    expect(eq3.mismatches.find((m) => m.period === period)).toBeUndefined();
    // 3900 yopilgandan keyin oyning foydasini o'zida saqlaydi
    expect(pnl.netProfit).toBe(pnl.revenue.total - pnl.expenses.total);
  });

  it('yanvar: 5 o\'quvchi × 600 000 = 3 000 000 daromad', async () => {
    const pnl = await profitAndLoss('2026-01');
    expect(pnl.revenue.tuition).toBe(soms(3_000_000));
    expect(pnl.expenses.salaries).toBe(soms(13_000_000));
    expect(pnl.expenses.rent).toBe(IJARA);
    expect(pnl.expenses.utilities).toBe(soms(2_000_000));
    expect(pnl.expenses.marketing).toBe(soms(4_000_000));
    expect(pnl.netProfit).toBe(soms(3_000_000) - soms(29_000_000));
  });

  it('31-mart: oldindan to\'lov to\'liq yopildi (2000 = 0)', async () => {
    const bs = await balanceSheet(utcDate(2026, 3, 31));
    expect(bs.liabilities.deferredRevenue).toBe(0);
  });
});

describe('Reconcile — buzuq provodka yozilmaydi', () => {
  it('Σdebit !== Σcredit bo\'lsa throw beradi va DB\'ga tushmaydi', async () => {
    const before = await JournalEntry.countDocuments();

    await expect(
      postEntry({
        date: utcDate(2026, 3, 15),
        sourceType: 'student_payment',
        description: 'ATAYLAB BUZUQ: 1 tiyin farq',
        lines: [
          {
            accountCode: A.BANK,
            debit: soms(1_000_000),
            credit: 0,
            cf: 'operating',
            cfLabel: 'student_payments',
          },
          { accountCode: A.OLDINDAN_TOLOV, debit: 0, credit: soms(1_000_000) - 1 },
        ],
      }),
    ).rejects.toThrow(LedgerError);

    expect(await JournalEntry.countDocuments()).toBe(before);
  });

  it('buzuq urinishdan keyin ham ledger toza', async () => {
    const after = await runReconcile();
    expect(after.clean, `\n${formatReconcileReport(after)}\n`).toBe(true);
  });
});

/**
 * Reconcile'ning o'zi ishlayotganini isbotlash.
 * Yuqoridagi testlar "toza" deb aytadi — lekin doim "toza" deb aytadigan reconcile
 * hech narsani isbotlamaydi. Shuning uchun validatsiyani CHETLAB O'TIB (to'g'ridan-to'g'ri
 * driver orqali) buzuq yozuv qo'yamiz va reconcile uni topishi kerak.
 */
describe('Reconcile — buzilishni haqiqatan topadi', () => {
  it('validatsiyasiz kiritilgan balanslashmagan yozuvni topadi', async () => {
    const result = await JournalEntry.collection.insertOne({
      date: utcDate(2026, 3, 20),
      period: '2026-03',
      entryType: 'business',
      sourceType: 'student_payment',
      description: 'DRIVER ORQALI KIRITILGAN BUZUQ YOZUV',
      lines: [
        {
          accountCode: A.BANK,
          debit: soms(5_000_000),
          credit: 0,
          cf: 'operating',
          cfLabel: 'student_payments',
        },
        { accountCode: A.OLDINDAN_TOLOV, debit: 0, credit: soms(4_000_000) },
      ],
    });

    const dirty = await runReconcile();
    expect(dirty.clean).toBe(false);

    // [1] balans tenglamasi buzilgan bo'lishi kerak: aktiv 1 mln ga ortiq
    expect(dirty.equalities[0].mismatches.map((m) => m.period)).toContain('2026-03');
    expect(dirty.equalities[0].totalDiff).toBe(soms(1_000_000));

    // "Σdebit === Σcredit" invarianti ham buzilgan bo'lishi kerak
    const balanced = dirty.invariants.find((i) => i.title.includes('Σdebit'));
    expect(balanced?.ok).toBe(false);
    expect(balanced?.violations.join(' ')).toContain('DRIVER ORQALI');

    // Hisobot matnida ham ko'rinadi
    expect(formatReconcileReport(dirty)).toContain('NATIJA: FARQ TOPILDI');

    // Tozalaymiz — ledger yana toza bo'lishi kerak
    await JournalEntry.collection.deleteOne({ _id: result.insertedId });
    const cleaned = await runReconcile();
    expect(cleaned.clean, `\n${formatReconcileReport(cleaned)}\n`).toBe(true);
  });

  it('teglanmagan cash line\'ni topadi', async () => {
    const result = await JournalEntry.collection.insertOne({
      date: utcDate(2026, 3, 21),
      period: '2026-03',
      entryType: 'business',
      sourceType: 'student_payment',
      description: 'cf TEGI YO\'Q CASH LINE',
      lines: [
        { accountCode: A.BANK, debit: soms(1_000_000), credit: 0 }, // cf yo'q!
        { accountCode: A.OLDINDAN_TOLOV, debit: 0, credit: soms(1_000_000) },
      ],
    });

    const dirty = await runReconcile();
    expect(dirty.clean).toBe(false);
    const tagging = dirty.invariants.find((i) => i.title.includes('cf bor'));
    expect(tagging?.ok).toBe(false);
    // Pul oqimi bog'lanishi ham buziladi: teglanmagan pul hech qaysi toifaga tushmadi
    expect(dirty.equalities[1].mismatches.map((m) => m.period)).toContain('2026-03');

    await JournalEntry.collection.deleteOne({ _id: result.insertedId });
    expect((await runReconcile()).clean).toBe(true);
  });

  it('yopilmagan oyni topadi (sof foyda !== Δ3900)', async () => {
    const closing = await JournalEntry.findOneAndDelete({
      period: '2026-03',
      entryType: 'closing',
    }).lean();
    expect(closing).not.toBeNull();

    const dirty = await runReconcile();
    expect(dirty.clean).toBe(false);
    expect(dirty.equalities[2].mismatches.map((m) => m.period)).toContain('2026-03');
    const closingInvariant = dirty.invariants.find((i) => i.title.includes('closing entry'));
    expect(closingInvariant?.ok).toBe(false);

    await JournalEntry.collection.insertOne(closing as never);
    expect((await runReconcile()).clean).toBe(true);
  });
});
