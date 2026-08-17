/**
 * Pul modeli — hamma summa TIYINDA, butun son. 1 so'm = 100 tiyin.
 *
 * Nima uchun float emas: 0.1 + 0.2 !== 0.3. Buxgalteriyada bu xato har provodkada
 * bir necha tiyinga to'planadi va oxirida "Aktivlar = Majburiyatlar + Kapital"
 * tenglamasi ~0 emas, ~0.0000001 bo'lib chiqadi. Biz aynan tenglikni tekshiramiz
 * (epsilon yo'q), shuning uchun butun sondan boshqa variant yo'q.
 */

export type Tiyin = number;

export const TIYIN_PER_SUM = 100;

/** Summa haqiqiy butun son (tiyin) ekanini tekshiradi. Buzilsa — throw. */
export function assertTiyin(value: unknown, what = 'summa'): asserts value is Tiyin {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(
      `${what} butun son (tiyin) bo'lishi kerak, olindi: ${String(value)} (${typeof value})`,
    );
  }
}

/** So'mdan tiyinga. Kasrli so'm ham qabul qilinadi (masalan 1234.56), lekin tiyindan mayda emas. */
export function soms(amount: number): Tiyin {
  const tiyin = Math.round(amount * TIYIN_PER_SUM);
  if (Math.abs(amount * TIYIN_PER_SUM - tiyin) > 1e-6) {
    throw new Error(`${amount} so'm tiyinga bo'linmaydi (tiyindan mayda birlik yo'q)`);
  }
  assertTiyin(tiyin, `${amount} so'm`);
  return tiyin;
}

/** Tiyinlarni qo'shadi va natija ham xavfsiz butun son ekanini tekshiradi. */
export function addTiyin(...values: Tiyin[]): Tiyin {
  let total = 0;
  for (const v of values) {
    assertTiyin(v);
    total += v;
  }
  assertTiyin(total, 'yig\'indi');
  return total;
}

/**
 * amount × numerator / denominator, natija yaxlitlanadi (yarim yuqoriga).
 * Foiz hisoblash uchun: mulDiv(qoldiq, 18, 1200) = yillik 18% ning oylik qismi.
 * Oraliq ko'paytma butun sonda bajariladi (2^53 chegarasi tekshiriladi), faqat
 * bo'lish natijasi yaxlitlanadi — shu sabab natija deterministik.
 */
export function mulDiv(amount: Tiyin, numerator: number, denominator: number): Tiyin {
  assertTiyin(amount, 'mulDiv summasi');
  assertTiyin(numerator, 'mulDiv numerator');
  assertTiyin(denominator, 'mulDiv denominator');
  if (denominator === 0) throw new Error('mulDiv: denominator 0 bo\'lishi mumkin emas');
  const product = amount * numerator;
  assertTiyin(product, 'mulDiv ko\'paytmasi');
  const result = Math.round(product / denominator);
  assertTiyin(result, 'mulDiv natijasi');
  return result;
}

/**
 * Summani `parts` ta bo'lakka YO'QOTISHSIZ bo'ladi: Σ bo'laklar === total, aniq.
 * Qoldiq birinchi bo'laklarga bittadan tiyin qilib tarqatiladi.
 * Masalan allocate(100_000, 3) = [33_334, 33_333, 33_333].
 *
 * Bu funksiya "plug qator" ni keraksiz qiladi: oldindan to'lov N oyga bo'linganda
 * oxirgi oyda 2000-account aynan nolga tushadi.
 */
export function allocate(total: Tiyin, parts: number): Tiyin[] {
  assertTiyin(total, 'taqsimlanadigan summa');
  if (!Number.isInteger(parts) || parts < 1) {
    throw new Error(`allocate: bo'laklar soni musbat butun son bo'lishi kerak, olindi ${parts}`);
  }
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / parts);
  const remainder = abs - base * parts;
  const result: Tiyin[] = [];
  for (let i = 0; i < parts; i++) {
    result.push(sign * (base + (i < remainder ? 1 : 0)));
  }
  // Ishonch uchun: yig'indi aynan mos kelishi shart.
  const check = result.reduce((a, b) => a + b, 0);
  if (check !== total) throw new Error(`allocate buzildi: ${check} !== ${total}`);
  return result;
}

/** Konsol/hisobot uchun: 180000000 → "1 800 000 so'm". Faqat ko'rsatish uchun. */
export function formatSum(tiyin: Tiyin): string {
  assertTiyin(tiyin, 'formatlanadigan summa');
  const negative = tiyin < 0;
  const abs = Math.abs(tiyin);
  const whole = Math.trunc(abs / TIYIN_PER_SUM);
  const frac = abs % TIYIN_PER_SUM;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const body = frac === 0 ? grouped : `${grouped},${String(frac).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${body} so'm`;
}
