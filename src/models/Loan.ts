import { Schema, model } from 'mongoose';

export interface LoanDoc {
  _id: string;
  bank: string;
  /** Olingan summa, tiyin. */
  principal: number;
  /** Yillik foiz stavkasi, butun foizda (18 = 18%). */
  annualRatePercent: number;
  startDate: Date;
  /** Oylik to'lov (asosiy qarz + foiz), tiyin. */
  monthlyPayment: number;
  /** To'lov kuni (oyning sanasi). */
  paymentDay: number;
}

const loanSchema = new Schema<LoanDoc>(
  {
    _id: { type: String, required: true },
    bank: { type: String, required: true },
    principal: { type: Number, required: true },
    annualRatePercent: { type: Number, required: true },
    startDate: { type: Date, required: true },
    monthlyPayment: { type: Number, required: true },
    paymentDay: { type: Number, required: true },
  },
  { collection: 'loans', versionKey: false, _id: false },
);

export const Loan = model<LoanDoc>('Loan', loanSchema);
