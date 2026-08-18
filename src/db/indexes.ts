import type { IndexDescription } from 'mongodb';
import { JournalEntry } from '../models/JournalEntry';

/**
 * Index'lar. Har biri aniq bir so'rov uchun:
 *  - { period }                     → P&L va oylik totals
 *  - { date }                       → balanceAsOf($lte) va davr bo'yicha filtr
 *  - { entryType, period }          → closing entry'ni topish / hisobotdan chiqarib tashlash
 *  - { lines.accountCode, date }    → bitta hisob bo'yicha qoldiq
 *  - { sourceType, sourceId }       → hodisadan provodkani topish (audit)
 */
export const JOURNAL_INDEXES: IndexDescription[] = [
  { key: { period: 1 }, name: 'period_1' },
  { key: { date: 1 }, name: 'date_1' },
  { key: { entryType: 1, period: 1 }, name: 'entryType_1_period_1' },
  { key: { 'lines.accountCode': 1, date: 1 }, name: 'lines.accountCode_1_date_1' },
  { key: { sourceType: 1, sourceId: 1 }, name: 'sourceType_1_sourceId_1' },
  // Storno: "bu provodka allaqachon bekor qilinganmi?" tekshiruvi uchun.
  { key: { reversalOf: 1 }, name: 'reversalOf_1', sparse: true },
];

export async function ensureIndexes(): Promise<void> {
  await JournalEntry.collection.createIndexes(JOURNAL_INDEXES);
}
