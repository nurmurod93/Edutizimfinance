/**
 * API TIYINDA qaytaradi (butun son). Formatlash faqat shu yerda —
 * hech qanday hisob-kitob frontendda bajarilmaydi.
 */

const numberFormat = new Intl.NumberFormat('uz-UZ');

export function sums(tiyin: number): string {
  const negative = tiyin < 0;
  const absolute = Math.abs(tiyin);
  const whole = Math.trunc(absolute / 100);
  const fraction = absolute % 100;
  const text =
    fraction === 0
      ? numberFormat.format(whole)
      : `${numberFormat.format(whole)},${String(fraction).padStart(2, '0')}`;
  return negative ? `−${text}` : text;
}

/** cfLabel → o'zbekcha nom. */
export const CF_LABELS: Record<string, string> = {
  student_payments: 'O’quvchi to’lovlari',
  refund: 'Qaytarilgan to’lovlar',
  salaries: 'Ish haqi',
  rent: 'Ijara',
  utilities: 'Kommunal',
  marketing: 'Marketing',
  loan_interest: 'Kredit foizi',
  loan_principal: 'Kredit asosiy qarzi',
  loan_received: 'Olingan kredit',
  capital_contribution: 'Investor kapitali',
  equipment_purchase: 'Jihoz xaridi',
  collection: 'Inkassatsiya',
};

export const cfLabel = (key: string): string => CF_LABELS[key] ?? key;
