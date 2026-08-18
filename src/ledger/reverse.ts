/**
 * Storno — provodkani BEKOR QILISH.
 *
 * Nima uchun tahrirlash yoki o'chirish emas: double-entry ledger append-only bo'lishi kerak.
 * Yozilgan provodkani o'zgartirish audit izini yo'q qiladi — "bu raqam qayerdan chiqdi?"
 * degan savolga javob bermay qo'yadi va o'tgan oy hisoboti sabab ko'rsatmasdan o'zgaradi.
 * Shuning uchun xato provodka TESKARI provodka bilan yopiladi: ikkalasi ham jurnalda qoladi,
 * netto ta'siri esa nol.
 *
 * Teskari provodkada debit va credit joyi almashadi, `cf`/`cfLabel` esa O'ZGARMAYDI —
 * ya'ni operatsion kirimning bekor qilinishi operatsion chiqim bo'lib ko'rinadi. Bu to'g'ri:
 * pul haqiqatan ham teskari yo'nalishda harakat qilgan.
 */

import type { JournalEntryDoc, JournalLine } from '../domain/types';
import { JournalEntry } from '../models/JournalEntry';
import { postEntry } from './post';

export class ReverseError extends Error {}

export interface ReverseResult {
  original: JournalEntryDoc & { _id: string };
  reversal: JournalEntryDoc;
}

export async function reverseEntry(entryId: string, when?: Date): Promise<ReverseResult> {
  const original = await JournalEntry.findById(entryId).lean();
  if (!original) throw new ReverseError(`Provodka topilmadi: ${entryId}`);

  if (original.entryType === 'closing') {
    throw new ReverseError(
      'Closing entry storno qilinmaydi — oyni qayta ochish kerak (DELETE /api/periods/:period/close)',
    );
  }

  const already = await JournalEntry.countDocuments({ reversalOf: String(original._id) });
  if (already > 0) {
    throw new ReverseError(`Bu provodka allaqachon storno qilingan: ${entryId}`);
  }

  const lines: JournalLine[] = original.lines.map((line) => ({
    accountCode: line.accountCode,
    debit: line.credit, // joyi almashadi
    credit: line.debit,
    ...(line.cf ? { cf: line.cf } : {}),
    ...(line.cfLabel ? { cfLabel: line.cfLabel } : {}),
    ...(line.memo ? { memo: line.memo } : {}),
  }));

  const reversal = await postEntry({
    date: when ?? original.date,
    entryType: 'business',
    sourceType: original.sourceType,
    sourceId: original.sourceId,
    description: `STORNO: ${original.description}`,
    reversalOf: String(original._id),
    lines,
  });

  return { original: { ...original, _id: String(original._id) }, reversal };
}
