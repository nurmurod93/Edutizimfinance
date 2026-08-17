import { Schema, model } from 'mongoose';

export interface EmployeeDoc {
  _id: string;
  name: string;
  role: string;
  /** Oylik ish haqi, tiyin. */
  monthlySalary: number;
}

const employeeSchema = new Schema<EmployeeDoc>(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    role: { type: String, required: true },
    monthlySalary: { type: Number, required: true },
  },
  { collection: 'employees', versionKey: false, _id: false },
);

export const Employee = model<EmployeeDoc>('Employee', employeeSchema);
