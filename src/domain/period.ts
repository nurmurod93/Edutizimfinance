/**
 * Sana va davr (period) — timezone bug'ini butunlay yo'q qilish uchun bitta joyda.
 *
 * Qoida: sana HAR DOIM UTC yarim tunda saqlanadi, period ('YYYY-MM') shu UTC sanadan
 * hosil qilinadi. Kodda `getMonth()`, `getDate()`, `new Date(y, m, d)` kabi LOKAL
 * variantlar ishlatilmaydi — faqat `Date.UTC` va `getUTC*`.
 *
 * Nima uchun muhim: Toshkent UTC+5. `new Date(2026, 0, 31)` lokal yarim tun = UTC bo'yicha
 * 30-yanvar 19:00. Shunda 31-yanvardagi closing entry yanvarga emas, yanvar oxiriga tushib,
 * period '2026-01' bo'lsa ham `date` bir kun orqaga surilgan bo'lardi va
 * `balanceAsOf('2026-01-31')` uni ba'zan qamrab, ba'zan qamramay qolardi.
 */

export type Period = string; // 'YYYY-MM'

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** UTC yarim tundagi sana. m — 1..12. */
export function utcDate(year: number, month: number, day: number): Date {
  if (month < 1 || month > 12) throw new Error(`utcDate: oy 1..12 bo'lishi kerak, olindi ${month}`);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) {
    throw new Error(`utcDate: mavjud bo'lmagan sana ${year}-${month}-${day}`);
  }
  return date;
}

/** 'YYYY-MM-DD' → UTC yarim tundagi Date. Boshqa formatlar qabul qilinmaydi. */
export function parseUtcDate(text: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new Error(`Sana 'YYYY-MM-DD' formatida bo'lishi kerak, olindi: ${text}`);
  return utcDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Sana aynan UTC yarim tunda ekanini tekshiradi. */
export function assertUtcMidnight(date: Date): void {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error(`Yaroqsiz sana: ${String(date)}`);
  }
  if (
    date.getUTCHours() !== 0 ||
    date.getUTCMinutes() !== 0 ||
    date.getUTCSeconds() !== 0 ||
    date.getUTCMilliseconds() !== 0
  ) {
    throw new Error(
      `Sana UTC yarim tunda bo'lishi kerak, olindi: ${date.toISOString()}. utcDate(y, m, d) ishlating.`,
    );
  }
}

/** Sanadan period hosil qiladi — FAQAT UTC komponentlari bo'yicha. */
export function periodOf(date: Date): Period {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error(`periodOf: yaroqsiz sana ${String(date)}`);
  }
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function assertPeriod(period: string): asserts period is Period {
  if (!PERIOD_RE.test(period)) {
    throw new Error(`Period 'YYYY-MM' formatida bo'lishi kerak, olindi: ${period}`);
  }
}

export function parsePeriod(period: Period): { year: number; month: number } {
  assertPeriod(period);
  return { year: Number(period.slice(0, 4)), month: Number(period.slice(5, 7)) };
}

/** Oyning birinchi kuni (UTC yarim tun). */
export function periodStart(period: Period): Date {
  const { year, month } = parsePeriod(period);
  return utcDate(year, month, 1);
}

/** Oyning oxirgi kuni (UTC yarim tun). Date.UTC(y, m, 0) = oldingi oyning oxirgi kuni. */
export function periodEnd(period: Period): Date {
  const { year, month } = parsePeriod(period);
  return new Date(Date.UTC(year, month, 0));
}

export function daysInMonth(period: Period): number {
  return periodEnd(period).getUTCDate();
}

export function addMonths(period: Period, count: number): Period {
  const { year, month } = parsePeriod(period);
  const index = year * 12 + (month - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function previousPeriod(period: Period): Period {
  return addMonths(period, -1);
}

export function nextPeriod(period: Period): Period {
  return addMonths(period, 1);
}

/** Ikki period orasidagi oylar soni (to − from). */
export function periodDiff(from: Period, to: Period): number {
  const a = parsePeriod(from);
  const b = parsePeriod(to);
  return (b.year * 12 + b.month) - (a.year * 12 + a.month);
}

/** [from … to] oralig'idagi barcha oylar, ikkala chekka ham kiradi. */
export function periodRange(from: Period, to: Period): Period[] {
  const count = periodDiff(from, to);
  if (count < 0) return [];
  const result: Period[] = [];
  for (let i = 0; i <= count; i++) result.push(addMonths(from, i));
  return result;
}
