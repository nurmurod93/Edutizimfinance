import { Schema, model } from 'mongoose';

/**
 * O'quvchi — ma'lumot manbai, hisobot manbai EMAS.
 * Hisobotlar faqat journal'dan hisoblanadi; bu collection provodkalarni
 * generatsiya qilish va audit uchun (kim, qancha, qachon) saqlanadi.
 */
export interface StudentDoc {
  _id: string;
  name: string;
  /** Chegirmagacha oylik to'lov, tiyin. */
  baseFee: number;
  /** 0, 10..30 */
  discountPercent: number;
  /** Chegirmadan keyingi oylik to'lov (net metod), tiyin. */
  monthlyFee: number;
  /** true — har 3 oyda oldindan to'laydi. */
  paysQuarterly: boolean;
  joinedPeriod: string;
  leftPeriod?: string;
}

const studentSchema = new Schema<StudentDoc>(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    baseFee: { type: Number, required: true },
    discountPercent: { type: Number, required: true, default: 0 },
    monthlyFee: { type: Number, required: true },
    paysQuarterly: { type: Boolean, required: true, default: false },
    joinedPeriod: { type: String, required: true },
    leftPeriod: { type: String, required: false },
  },
  { collection: 'students', versionKey: false, _id: false },
);

export const Student = model<StudentDoc>('Student', studentSchema);
