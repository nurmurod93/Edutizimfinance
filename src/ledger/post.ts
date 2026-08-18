import { accountExists, isCash, isClosingAllowed } from '../domain/accounts';
import { assertUtcMidnight, periodOf } from '../domain/period';
import type { JournalEntryDoc, JournalEntryInput } from '../domain/types';
import { JournalEntry } from '../models/JournalEntry';

/** Provodka qoidalari buzilganda tashlanadigan xato. */
export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerError';
  }
}

/**
 * Provodkani tekshiradi va DB'ga yoziladigan hujjatni qaytaradi.
 * DB'ga tegmaydi — shu sabab testlarda ham, bulk yozishda ham bir xil ishlatiladi.
 *
 * Bitta ham qoida buzilsa — LedgerError. "Deyarli to'g'ri" provodka yozilmaydi:
 * balanslashmagan yozuv bazaga tushsa, uni keyin topish deyarli imkonsiz.
 */
export function validateEntry(input: JournalEntryInput): JournalEntryDoc {
  const { date, sourceType, description, lines } = input;
  const entryType = input.entryType ?? 'business';
  const where = `${sourceType} (${description})`;

  // 8-qoida: period HAR DOIM date'dan hosil qilinadi, parametrdan olinmaydi.
  assertUtcMidnight(date);
  const period = periodOf(date);

  if (!description || !description.trim()) {
    throw new LedgerError(`Provodkada izoh (description) bo'lishi shart: ${sourceType}`);
  }

  // 1-qoida: kamida ikkita line — aks holda bu double-entry emas.
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new LedgerError(
      `Provodkada kamida 2 ta line bo'lishi kerak, olindi ${lines?.length ?? 0}: ${where}`,
    );
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const [i, line] of lines.entries()) {
    const at = `${where}, line #${i + 1} (${line.accountCode})`;

    // 4-qoida: hisob kodi hisoblar rejasida bo'lishi shart.
    if (!accountExists(line.accountCode)) {
      throw new LedgerError(`Noma'lum hisob kodi '${line.accountCode}': ${at}`);
    }

    // 2-qoida: summalar butun son, manfiy emas.
    if (!Number.isSafeInteger(line.debit) || line.debit < 0) {
      throw new LedgerError(`debit manfiy bo'lmagan butun son bo'lishi kerak (${line.debit}): ${at}`);
    }
    if (!Number.isSafeInteger(line.credit) || line.credit < 0) {
      throw new LedgerError(
        `credit manfiy bo'lmagan butun son bo'lishi kerak (${line.credit}): ${at}`,
      );
    }
    if (line.debit > 0 && line.credit > 0) {
      throw new LedgerError(`Bitta line'da debit ham, credit ham > 0 bo'la olmaydi: ${at}`);
    }
    if (line.debit === 0 && line.credit === 0) {
      throw new LedgerError(`Bo'sh line (debit = credit = 0) yozilmaydi: ${at}`);
    }

    // 5/6-qoida: cf teg FAQAT va HAR DOIM cash hisobda bo'ladi.
    const cash = isCash(line.accountCode);
    if (cash && !line.cf) {
      throw new LedgerError(`Cash hisob line'ida cf toifasi bo'lishi shart: ${at}`);
    }
    if (!cash && line.cf) {
      throw new LedgerError(`Cash bo'lmagan hisobda cf bo'lmasligi kerak (cf='${line.cf}'): ${at}`);
    }
    // cfLabel — hisobot detali uchun; cf bor joyda majburiy, yo'q joyda taqiqlangan.
    if (cash && !line.cfLabel) {
      throw new LedgerError(`Cash hisob line'ida cfLabel bo'lishi shart: ${at}`);
    }
    if (!cash && line.cfLabel) {
      throw new LedgerError(`Cash bo'lmagan hisobda cfLabel bo'lmasligi kerak: ${at}`);
    }

    // 7-qoida: closing entry faqat daromad/xarajat/3900 ga tegadi.
    if (entryType === 'closing' && !isClosingAllowed(line.accountCode)) {
      throw new LedgerError(
        `Closing entry'da faqat daromad/xarajat/3900 hisoblari bo'ladi, olindi '${line.accountCode}': ${at}`,
      );
    }

    totalDebit += line.debit;
    totalCredit += line.credit;
  }

  // 3-qoida: ANIQ tenglik. Epsilon yo'q — summalar butun son, taxminiy tenglik kerak emas.
  if (totalDebit !== totalCredit) {
    throw new LedgerError(
      `Provodka balanslashmagan: Σdebit=${totalDebit} !== Σcredit=${totalCredit} (farq ${
        totalDebit - totalCredit
      }): ${where}`,
    );
  }
  if (!Number.isSafeInteger(totalDebit)) {
    throw new LedgerError(`Provodka yig'indisi xavfsiz butun son emas: ${totalDebit}: ${where}`);
  }

  return {
    date,
    period,
    entryType,
    sourceType,
    sourceId: input.sourceId,
    description,
    reversalOf: input.reversalOf,
    lines,
  };
}

/** Bitta provodkani tekshirib yozadi. */
export async function postEntry(input: JournalEntryInput): Promise<JournalEntryDoc> {
  const doc = validateEntry(input);
  await JournalEntry.create(doc);
  return doc;
}

/**
 * Ko'p provodkani bir marta yozadi (seed uchun). Avval HAMMASI tekshiriladi —
 * bittasi buzuq bo'lsa, hech biri yozilmaydi.
 */
export async function postEntries(inputs: JournalEntryInput[]): Promise<JournalEntryDoc[]> {
  const docs = inputs.map(validateEntry);
  if (docs.length > 0) {
    await JournalEntry.insertMany(docs, { ordered: false });
  }
  return docs;
}
