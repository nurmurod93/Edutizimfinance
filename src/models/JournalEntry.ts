import { Schema, model } from 'mongoose';
import type { JournalEntryDoc, JournalLine } from '../domain/types';

/**
 * ASOSIY model — tizimning yagona haqiqat manbai.
 * Uchala hisobot ham faqat shu collection'dan hisoblanadi; hech qanday hisobot
 * alohida jadvalda saqlanmaydi.
 *
 * Summalar BSON'da double sifatida yotadi, lekin qiymatlar HAR DOIM butun son (tiyin).
 * Double butun sonlarni 2^53 gacha aniq saqlaydi — bizning eng katta yig'indi ~5·10^12 tiyin,
 * ya'ni chegaradan uch tartib past. Shu sabab $sum ham aniq ishlaydi.
 */

const nonNegativeTiyin = {
  validator: (value: number) => Number.isSafeInteger(value) && value >= 0,
  message: (props: { path: string; value: unknown }) =>
    `${props.path} manfiy bo'lmagan butun son (tiyin) bo'lishi kerak, olindi: ${String(props.value)}`,
};

const lineSchema = new Schema<JournalLine>(
  {
    accountCode: { type: String, required: true },
    debit: { type: Number, required: true, validate: nonNegativeTiyin },
    credit: { type: Number, required: true, validate: nonNegativeTiyin },
    cf: {
      type: String,
      enum: ['operating', 'investing', 'financing', 'transfer'],
      required: false,
    },
    cfLabel: { type: String, required: false },
    memo: { type: String, required: false },
  },
  { _id: false },
);

const journalEntrySchema = new Schema<JournalEntryDoc>(
  {
    date: { type: Date, required: true }, // UTC yarim tun
    period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, // date'dan hosil bo'ladi
    entryType: { type: String, enum: ['business', 'closing'], required: true, default: 'business' },
    sourceType: { type: String, required: true },
    sourceId: { type: String, required: false },
    description: { type: String, required: true },
    // Storno provodkasi bo'lsa — bekor qilingan provodkaning _id si.
    // Jurnal APPEND-ONLY: yozilgan provodka o'zgartirilmaydi va o'chirilmaydi,
    // xato faqat teskari provodka bilan yopiladi.
    reversalOf: { type: String, required: false },
    lines: { type: [lineSchema], required: true },
  },
  {
    collection: 'journal_entries',
    versionKey: false,
    timestamps: false,
    minimize: false,
  },
);

export const JournalEntry = model<JournalEntryDoc>('JournalEntry', journalEntrySchema);
