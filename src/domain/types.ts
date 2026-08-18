import type { Tiyin } from './money';
import type { Period } from './period';

/**
 * Pul oqimi toifasi. Faqat CASH hisob (1000/1010) tegadigan line'da bo'ladi.
 * 'transfer' — kassa↔bank harakati: hisobotda ko'rsatilmaydi va oylik nettosi
 * 0 bo'lishi reconcile'da tekshiriladi (aks holda pul "yo'qoladi" yoki "paydo bo'ladi").
 */
export type CashFlowCategory = 'operating' | 'investing' | 'financing' | 'transfer';

export type EntryType = 'business' | 'closing';

/** Pul oqimi hisobotidagi detal qatorlari. */
export type CfLabel =
  | 'student_payments'
  | 'refund'
  | 'salaries'
  | 'rent'
  | 'utilities'
  | 'marketing'
  | 'loan_interest'
  | 'loan_principal'
  | 'loan_received'
  | 'capital_contribution'
  | 'equipment_purchase'
  | 'collection';

/** Provodka manbai — qaysi biznes hodisadan kelib chiqqani. */
export type SourceType =
  | 'student_payment'
  | 'revenue_recognition'
  | 'salary_accrual'
  | 'salary_payment'
  | 'overhead_payment'
  | 'cash_collection'
  | 'capital_contribution'
  | 'loan_received'
  | 'loan_payment'
  | 'equipment_purchase'
  | 'prepayment_refund'
  | 'month_close';

export interface JournalLine {
  accountCode: string;
  debit: Tiyin; // tiyin, >= 0, butun son
  credit: Tiyin; // tiyin, >= 0, butun son
  cf?: CashFlowCategory; // FAQAT cash hisob line'ida
  cfLabel?: CfLabel; // hisobot detali uchun
  memo?: string;
}

/** postEntry() ga beriladigan ma'lumot. `period` bu yerda YO'Q — u `date`dan hisoblanadi. */
export interface JournalEntryInput {
  date: Date; // UTC yarim tun
  entryType?: EntryType; // default: 'business'
  sourceType: SourceType;
  sourceId?: string;
  description: string;
  /** Storno bo'lsa — bekor qilinayotgan provodkaning _id si. */
  reversalOf?: string;
  lines: JournalLine[];
}

/** DB'da saqlangan ko'rinishi. */
export interface JournalEntryDoc {
  date: Date;
  period: Period;
  entryType: EntryType;
  sourceType: SourceType;
  sourceId?: string;
  description: string;
  reversalOf?: string;
  lines: JournalLine[];
}
