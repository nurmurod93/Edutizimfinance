import { Schema, model } from 'mongoose';

/**
 * Enrollment — o'quvchining bitta oyga yozilishi.
 * Oy oxirida shu yozuvlar bo'yicha daromad tan olinadi (6.2): har enrollment uchun
 * bitta `Dr 2000 / Cr 4000` provodkasi.
 *
 * To'lamagan oyda enrollment YARATILMAYDI → o'sha oyda daromad ham yo'q
 * (debitorlik qarzi modelga kiritilmagan, sababi README'da).
 */
export interface EnrollmentDoc {
  studentId: string;
  period: string;
  /** Shu oyda tan olinadigan daromad, tiyin. */
  amount: number;
}

const enrollmentSchema = new Schema<EnrollmentDoc>(
  {
    studentId: { type: String, required: true },
    period: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { collection: 'enrollments', versionKey: false },
);

enrollmentSchema.index({ period: 1 });
enrollmentSchema.index({ studentId: 1, period: 1 }, { unique: true });

export const Enrollment = model<EnrollmentDoc>('Enrollment', enrollmentSchema);
