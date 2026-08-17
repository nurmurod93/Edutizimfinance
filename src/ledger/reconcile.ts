/**
 * Reconciliation — bazadagi HAMMA oy bo'yicha uchala tenglikni va olti invariantni tekshiradi.
 *
 * Ishlash prinsipi: 3 ta aggregation so'rovi, keyin hammasi xotirada hisoblanadi.
 * So'rovlar soni oylar soniga BOG'LIQ EMAS (36 oy uchun ham, 360 oy uchun ham 3 ta):
 *   1) loadTotals()          — 7.1 dagi yagona pass: period × hisob × cf × closing
 *   2) integrity $facet      — provodka/line darajasidagi struktura tekshiruvlari
 *   3) kunlik 2000/2100      — "hech qachon manfiy emas" ni kun aniqligida tekshirish
 *
 * Farq topilsa hech narsa "moslashtirilmaydi" — farq shundoq ko'rsatiladi va exit 1 bo'ladi.
 */

import {
  A,
  ASSET_ACCOUNTS,
  EQUITY_ACCOUNTS,
  EXPENSE_ACCOUNTS,
  LIABILITY_ACCOUNTS,
  REVENUE_ACCOUNTS,
  RETAINED_EARNINGS,
  isCash,
  signedBalance,
} from '../domain/accounts';
import { formatSum, type Tiyin } from '../domain/money';
import type { Period } from '../domain/period';
import { JournalEntry } from '../models/JournalEntry';
import { loadTotals, type TotalRow } from './totals';

const CASH_CODES: string[] = [A.KASSA, A.BANK];
const NON_NEGATIVE_CODES: string[] = [A.OLDINDAN_TOLOV, A.TOLANMAGAN_ISH_HAQI];

export interface Mismatch {
  period: Period;
  expected: Tiyin;
  actual: Tiyin;
  diff: Tiyin;
}

export interface EqualityResult {
  title: string;
  checked: number;
  mismatches: Mismatch[];
  totalDiff: Tiyin;
}

export interface InvariantResult {
  title: string;
  ok: boolean;
  violations: string[];
}

export interface ReconcileReport {
  periods: Period[];
  entryCount: number;
  lineCount: number;
  equalities: EqualityResult[];
  invariants: InvariantResult[];
  clean: boolean;
  elapsedMs: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2-so'rov: struktura tekshiruvlari. Har bir sub-pipeline faqat BUZILGAN
// yozuvlarni qaytaradi, shuning uchun natija doim kichik.
// ─────────────────────────────────────────────────────────────────────────────
interface IntegrityFacet {
  counts: { entries: number; lines: number }[];
  unbalanced: {
    period: Period;
    sourceType: string;
    description: string;
    totalDebit: number;
    totalCredit: number;
  }[];
  closingPerPeriod: { _id: Period; count: number }[];
  cashLinesWithoutCf: { period: Period; sourceType: string; account: string }[];
  nonCashLinesWithCf: { period: Period; sourceType: string; account: string }[];
}

async function loadIntegrity(): Promise<IntegrityFacet> {
  const [result] = await JournalEntry.aggregate<IntegrityFacet>([
    {
      $facet: {
        counts: [
          { $group: { _id: null, entries: { $sum: 1 }, lines: { $sum: { $size: '$lines' } } } },
          { $project: { _id: 0, entries: 1, lines: 1 } },
        ],
        unbalanced: [
          {
            $addFields: {
              totalDebit: { $sum: '$lines.debit' },
              totalCredit: { $sum: '$lines.credit' },
            },
          },
          { $match: { $expr: { $ne: ['$totalDebit', '$totalCredit'] } } },
          { $project: { _id: 0, period: 1, sourceType: 1, description: 1, totalDebit: 1, totalCredit: 1 } },
          { $limit: 20 },
        ],
        closingPerPeriod: [
          { $match: { entryType: 'closing' } },
          { $group: { _id: '$period', count: { $sum: 1 } } },
        ],
        cashLinesWithoutCf: [
          { $unwind: '$lines' },
          { $match: { 'lines.accountCode': { $in: CASH_CODES }, 'lines.cf': { $exists: false } } },
          { $project: { _id: 0, period: 1, sourceType: 1, account: '$lines.accountCode' } },
          { $limit: 20 },
        ],
        nonCashLinesWithCf: [
          { $unwind: '$lines' },
          { $match: { 'lines.accountCode': { $nin: CASH_CODES }, 'lines.cf': { $exists: true } } },
          { $project: { _id: 0, period: 1, sourceType: 1, account: '$lines.accountCode' } },
          { $limit: 20 },
        ],
      },
    },
  ]).allowDiskUse(true);

  return (
    result ?? {
      counts: [],
      unbalanced: [],
      closingPerPeriod: [],
      cashLinesWithoutCf: [],
      nonCashLinesWithCf: [],
    }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3-so'rov: 2000 va 2100 qoldig'i HAR KUNI manfiy emasligini tekshirish.
// Oy oxiri emas, aynan har bir harakat kuni tekshiriladi.
// ─────────────────────────────────────────────────────────────────────────────
async function findNegativeDays(): Promise<{ code: string; date: Date; balance: Tiyin }[]> {
  const rows = await JournalEntry.aggregate<{
    _id: { code: string; date: Date };
    debit: number;
    credit: number;
  }>([
    { $match: { 'lines.accountCode': { $in: NON_NEGATIVE_CODES } } },
    { $unwind: '$lines' },
    { $match: { 'lines.accountCode': { $in: NON_NEGATIVE_CODES } } },
    {
      $group: {
        _id: { code: '$lines.accountCode', date: '$date' },
        debit: { $sum: '$lines.debit' },
        credit: { $sum: '$lines.credit' },
      },
    },
    { $sort: { '_id.date': 1 } },
  ]).allowDiskUse(true);

  const running = new Map<string, Tiyin>();
  const violations: { code: string; date: Date; balance: Tiyin }[] = [];
  for (const row of rows) {
    const code = row._id.code;
    const next = (running.get(code) ?? 0) + signedBalance(code, row.debit, row.credit);
    running.set(code, next);
    if (next < 0) violations.push({ code, date: row._id.date, balance: next });
  }
  return violations;
}

/** Har oy oxiridagi qoldiqlar — totals'dan prefiks yig'indi bilan. */
function monthEndBalances(rows: TotalRow[], periods: Period[]): Map<Period, Map<string, Tiyin>> {
  const movement = new Map<Period, Map<string, Tiyin>>();
  for (const row of rows) {
    let byAccount = movement.get(row.period);
    if (!byAccount) movement.set(row.period, (byAccount = new Map()));
    const delta = signedBalance(row.accountCode, row.debit, row.credit);
    byAccount.set(row.accountCode, (byAccount.get(row.accountCode) ?? 0) + delta);
  }

  const running = new Map<string, Tiyin>();
  const result = new Map<Period, Map<string, Tiyin>>();
  for (const period of periods) {
    for (const [code, delta] of movement.get(period) ?? []) {
      running.set(code, (running.get(code) ?? 0) + delta);
    }
    result.set(period, new Map(running));
  }
  return result;
}

const sumOf = (balances: Map<string, Tiyin>, codes: readonly string[]): Tiyin =>
  codes.reduce((acc, code) => acc + (balances.get(code) ?? 0), 0);

export async function runReconcile(): Promise<ReconcileReport> {
  const startedAt = process.hrtime.bigint();

  const [rows, integrity, negativeDays] = await Promise.all([
    loadTotals(),
    loadIntegrity(),
    findNegativeDays(),
  ]);

  const periods = [...new Set(rows.map((r) => r.period))].sort();
  const balancesAt = monthEndBalances(rows, periods);
  const byPeriod = new Map<Period, TotalRow[]>();
  for (const row of rows) {
    const list = byPeriod.get(row.period);
    if (list) list.push(row);
    else byPeriod.set(row.period, [row]);
  }

  // ── [1] Aktivlar = Majburiyatlar + Kapital (har oyning oxirgi kuniga) ──────
  const eq1: EqualityResult = { title: 'Balans tenglamasi (A = L + E)', checked: 0, mismatches: [], totalDiff: 0 };
  for (const period of periods) {
    const balances = balancesAt.get(period)!;
    const assets = sumOf(balances, ASSET_ACCOUNTS);
    const liabilities = sumOf(balances, LIABILITY_ACCOUNTS);
    // Yopilmagan davr foydasi ham kapitalning bir qismi (7.4 ga qara).
    const currentEarnings = sumOf(balances, REVENUE_ACCOUNTS) - sumOf(balances, EXPENSE_ACCOUNTS);
    const equity = sumOf(balances, EQUITY_ACCOUNTS) + currentEarnings;
    eq1.checked++;
    const diff = assets - (liabilities + equity);
    if (diff !== 0) {
      eq1.mismatches.push({ period, expected: liabilities + equity, actual: assets, diff });
      eq1.totalDiff += Math.abs(diff);
    }
  }

  // ── [2] oy boshidagi pul + (operating + investing + financing) = oy oxiridagi pul ──
  const eq2: EqualityResult = { title: 'Pul oqimi bog\'lanishi', checked: 0, mismatches: [], totalDiff: 0 };
  let previousCash = 0;
  for (const period of periods) {
    const balances = balancesAt.get(period)!;
    const closingCash = sumOf(balances, CASH_CODES);
    let categorized = 0;
    for (const row of byPeriod.get(period) ?? []) {
      if (!isCash(row.accountCode)) continue;
      if (row.cf === 'operating' || row.cf === 'investing' || row.cf === 'financing') {
        categorized += row.debit - row.credit;
      }
    }
    eq2.checked++;
    const expected = closingCash;
    const actual = previousCash + categorized;
    const diff = actual - expected;
    if (diff !== 0) {
      eq2.mismatches.push({ period, expected, actual, diff });
      eq2.totalDiff += Math.abs(diff);
    }
    previousCash = closingCash;
  }

  // ── [3] oyning sof foydasi = 3900 balansining shu oydagi o'zgarishi ────────
  const eq3: EqualityResult = {
    title: 'Foyda bog\'lanishi (net profit = Δ retained earnings)',
    checked: 0,
    mismatches: [],
    totalDiff: 0,
  };
  for (const period of periods) {
    let revenue = 0;
    let expenses = 0;
    let delta3900 = 0;
    for (const row of byPeriod.get(period) ?? []) {
      if (row.accountCode === RETAINED_EARNINGS) delta3900 += row.credit - row.debit;
      if (row.closing) continue; // P&L faqat biznes provodkalaridan
      if (REVENUE_ACCOUNTS.includes(row.accountCode)) revenue += row.credit - row.debit;
      else if (EXPENSE_ACCOUNTS.includes(row.accountCode)) expenses += row.debit - row.credit;
    }
    eq3.checked++;
    const netProfit = revenue - expenses;
    const diff = netProfit - delta3900;
    if (diff !== 0) {
      eq3.mismatches.push({ period, expected: netProfit, actual: delta3900, diff });
      eq3.totalDiff += Math.abs(diff);
    }
  }

  // ── Qo'shimcha invariantlar ────────────────────────────────────────────────
  const invariants: InvariantResult[] = [];

  invariants.push({
    title: 'Har bir provodkada Σdebit === Σcredit',
    ok: integrity.unbalanced.length === 0,
    violations: integrity.unbalanced.map(
      (e) =>
        `${e.period} ${e.sourceType}: debit ${e.totalDebit} !== credit ${e.totalCredit} — ${e.description}`,
    ),
  });

  invariants.push({
    title: 'Cash line\'da cf bor, cash bo\'lmaganida yo\'q',
    ok: integrity.cashLinesWithoutCf.length === 0 && integrity.nonCashLinesWithCf.length === 0,
    violations: [
      ...integrity.cashLinesWithoutCf.map(
        (l) => `${l.period} ${l.sourceType}: ${l.account} cash, lekin cf yo'q`,
      ),
      ...integrity.nonCashLinesWithCf.map(
        (l) => `${l.period} ${l.sourceType}: ${l.account} cash emas, lekin cf bor`,
      ),
    ],
  });

  const transferViolations: string[] = [];
  for (const period of periods) {
    const net = (byPeriod.get(period) ?? [])
      .filter((row) => row.cf === 'transfer')
      .reduce((acc, row) => acc + row.debit - row.credit, 0);
    if (net !== 0) transferViolations.push(`${period}: transfer nettosi ${formatSum(net)}`);
  }
  invariants.push({
    title: 'cf=\'transfer\' bo\'yicha oylik netto = 0',
    ok: transferViolations.length === 0,
    violations: transferViolations,
  });

  const retainedViolations = rows
    .filter((row) => row.accountCode === RETAINED_EARNINGS && !row.closing)
    .map((row) => `${row.period}: 3900 ga biznes provodkasi tegdi (${row.debit}/${row.credit})`);
  invariants.push({
    title: '3900 ga faqat entryType=\'closing\' tegadi',
    ok: retainedViolations.length === 0,
    violations: retainedViolations,
  });

  invariants.push({
    title: '2000 va 2100 hech qachon manfiy emas (kunlik tekshiruv)',
    ok: negativeDays.length === 0,
    violations: negativeDays
      .slice(0, 20)
      .map((v) => `${v.date.toISOString().slice(0, 10)}: ${v.code} = ${formatSum(v.balance)}`),
  });

  // Har oyda ko'pi bilan bitta closing entry; daromad yoki xarajati bo'lgan oyda — aynan bitta.
  const closingCount = new Map<Period, number>(
    integrity.closingPerPeriod.map((row) => [row._id, row.count]),
  );
  const closingViolations: string[] = [];
  for (const period of periods) {
    const count = closingCount.get(period) ?? 0;
    if (count > 1) {
      closingViolations.push(`${period}: ${count} ta closing entry (1 bo'lishi kerak)`);
      continue;
    }
    const hasPnlActivity = (byPeriod.get(period) ?? []).some(
      (row) =>
        !row.closing &&
        (REVENUE_ACCOUNTS.includes(row.accountCode) || EXPENSE_ACCOUNTS.includes(row.accountCode)),
    );
    if (hasPnlActivity && count === 0) {
      closingViolations.push(`${period}: daromad/xarajat bor, lekin closing entry yo'q`);
    }
  }
  invariants.push({
    title: 'Har oyda aynan bitta closing entry (P&L faoliyati bo\'lgan oylarda)',
    ok: closingViolations.length === 0,
    violations: closingViolations,
  });

  const equalities = [eq1, eq2, eq3];
  const clean =
    equalities.every((e) => e.mismatches.length === 0) && invariants.every((i) => i.ok);

  return {
    periods,
    entryCount: integrity.counts[0]?.entries ?? 0,
    lineCount: integrity.counts[0]?.lines ?? 0,
    equalities,
    invariants,
    clean,
    elapsedMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
  };
}

const grouped = (value: number): string => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function formatReconcileReport(report: ReconcileReport): string {
  const out: string[] = [];
  out.push('EduTizim Finance — Reconciliation');
  const first = report.periods[0] ?? '—';
  const last = report.periods[report.periods.length - 1] ?? '—';
  out.push(
    `Davr: ${first} … ${last}   (${report.periods.length} oy, ${grouped(
      report.entryCount,
    )} entry, ${grouped(report.lineCount)} line)`,
  );
  out.push('');

  report.equalities.forEach((eq, index) => {
    out.push(`[${index + 1}] ${eq.title}`);
    out.push(
      `    Tekshirildi: ${eq.checked} oy   Mos kelmadi: ${eq.mismatches.length}   Jami farq: ${formatSum(
        eq.totalDiff,
      )}`,
    );
    for (const m of eq.mismatches) {
      out.push(
        `      ${m.period}  kutilgan ${formatSum(m.expected)}  olingan ${formatSum(
          m.actual,
        )}  farq ${formatSum(m.diff)}`,
      );
    }
  });

  out.push('');
  const okCount = report.invariants.filter((i) => i.ok).length;
  out.push(`Qo'shimcha invariantlar: ${okCount}/${report.invariants.length} OK`);
  for (const invariant of report.invariants) {
    if (invariant.ok) continue;
    out.push(`    ✗ ${invariant.title}`);
    for (const violation of invariant.violations) out.push(`        ${violation}`);
  }

  out.push('');
  out.push(
    `NATIJA: ${report.clean ? 'TOZA' : 'FARQ TOPILDI'}        (${(report.elapsedMs / 1000).toFixed(
      2,
    )}s)`,
  );
  return out.join('\n');
}
