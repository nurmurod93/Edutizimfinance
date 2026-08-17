import { Schema, model } from 'mongoose';

/**
 * Investor. `sharePercent` ixtiyoriy va HOZIRCHA ishlatilmaydi —
 * DECISIONS.md dagi qarorga ko'ra ulush kiritilgan kapitalga pro-rata hisoblanadi,
 * qat'iy foiz shartnoma bilan tasdiqlanganda shu maydon to'ldiriladi.
 */
export interface InvestorDoc {
  _id: string;
  name: string;
  sharePercent?: number;
  startDate: Date;
}

const investorSchema = new Schema<InvestorDoc>(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    sharePercent: { type: Number, required: false },
    startDate: { type: Date, required: true },
  },
  { collection: 'investors', versionKey: false, _id: false },
);

export const Investor = model<InvestorDoc>('Investor', investorSchema);
