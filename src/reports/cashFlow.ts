/**
 * Pul oqimi (Cash Flow) — 7.3.
 *
 *   opening      = oldingi oy oxiridagi pul (1000 + 1010)
 *   operating    = Σ (debit − credit)  cash line'lar, cf='operating'
 *   investing    = Σ (debit − credit)  cash line'lar, cf='investing'
 *   financing    = Σ (debit − credit)  cash line'lar, cf='financing'
 *   transfersNet = Σ (debit − credit)  cf='transfer'   → 0 BO'LISHI SHART
 *   netChange    = operating + investing + financing
 *   closing      = opening + netChange
 *
 * Butun hisobot BITTA aggregation pass'dan chiqadi: `loadTotals({ to: period })`
 * shu oygacha bo'lgan hamma oylarni beradi, opening esa undan oldingi oylar
 * yig'indisi sifatida xotirada hisoblanadi. Ya'ni opening/closing uchun alohida
 * so'rov yuborilmaydi.
 */

import { A, isCash } from '../domain/accounts';
import type { Tiyin } from '../domain/money';
import { assertPeriod, type Period } from '../domain/period';
import type { CashFlowCategory } from '../domain/types';
import { loadTotals, type TotalRow } from '../ledger/totals';

export interface CashFlowSection {
  /** Netto = kirim − chiqim. */
  net: Tiyin;
  /** cfLabel bo'yicha kirimlar. */
  inflows: Record<string, Tiyin>;
  /** cfLabel bo'yicha chiqimlar (musbat son sifatida). */
  outflows: Record<string, Tiyin>;
}

export interface CashFlowReport {
  period: Period;
  opening: Tiyin;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  /** Kassa↔bank harakati. Hisobotda ko'rsatilmaydi, 0 bo'lishi tekshiriladi. */
  transfersNet: Tiyin;
  netChange: Tiyin;
  closing: Tiyin;
}

function buildSection(rows: TotalRow[], category: CashFlowCategory): CashFlowSection {
  const inflows: Record<string, Tiyin> = {};
  const outflows: Record<string, Tiyin> = {};
  let net = 0;
  for (const row of rows) {
    if (row.cf !== category) continue;
    const label = row.cfLabel ?? 'other';
    if (row.debit > 0) inflows[label] = (inflows[label] ?? 0) + row.debit;
    if (row.credit > 0) outflows[label] = (outflows[label] ?? 0) + row.credit;
    net += row.debit - row.credit;
  }
  return { net, inflows, outflows };
}

export async function cashFlow(period: Period): Promise<CashFlowReport> {
  assertPeriod(period);

  // Bitta pass: shu oygacha (shu oy ham kiradi) bo'lgan barcha oylar.
  const all = await loadTotals({ to: period });
  const cashRows = all.filter((row) => isCash(row.accountCode));

  // opening — shu oygacha bo'lgan oylardagi pul harakati yig'indisi.
  let opening = 0;
  for (const row of cashRows) {
    if (row.period < period) opening += row.debit - row.credit;
  }

  const current = cashRows.filter((row) => row.period === period);

  const operating = buildSection(current, 'operating');
  const investing = buildSection(current, 'investing');
  const financing = buildSection(current, 'financing');
  const transfersNet = current
    .filter((row) => row.cf === 'transfer')
    .reduce((acc, row) => acc + row.debit - row.credit, 0);

  const netChange = operating.net + investing.net + financing.net;
  const closing = opening + netChange;

  // ASSERT 1: kassa↔bank ko'chirilishi hech qanday pul yaratmaydi va yo'qotmaydi.
  if (transfersNet !== 0) {
    throw new Error(
      `${period}: cf='transfer' nettosi 0 emas (${transfersNet} tiyin). ` +
        'Inkassatsiya provodkasi noto\'g\'ri yozilgan.',
    );
  }

  // ASSERT 2: toifalar bo'yicha hisoblangan qoldiq, hech qanday toifaga qaramay
  // hisoblangan haqiqiy pul qoldig'i bilan mos kelishi shart.
  const actualClosing = cashRows.reduce((acc, row) => acc + row.debit - row.credit, 0);
  if (closing !== actualClosing) {
    throw new Error(
      `${period}: pul oqimi bog'lanmadi. opening+netChange=${closing}, ` +
        `haqiqiy qoldiq (1000+1010)=${actualClosing}, farq ${closing - actualClosing} tiyin.`,
    );
  }

  return { period, opening, operating, investing, financing, transfersNet, netChange, closing };
}

/** Testlar va reconcile uchun: shu oy oxiridagi pul (1000 + 1010). */
export const CASH_CODES = [A.KASSA, A.BANK] as const;
