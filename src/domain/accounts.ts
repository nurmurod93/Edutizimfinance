/**
 * Hisoblar rejasi (chart of accounts) — haqiqat manbai shu konstanta.
 * DB'da alohida collection yo'q: hisoblar ro'yxati kodning bir qismi, migratsiya talab qilmaydi
 * va postEntry() validatsiyasi uni to'g'ridan-to'g'ri ishlatadi.
 */

import type { Tiyin } from './money';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export interface Account {
  code: string;
  name: string;
  type: AccountType;
}

/** Kodlarni matn sifatida yozmaslik uchun nomlangan konstantalar. */
export const A = {
  KASSA: '1000',
  BANK: '1010',
  ASOSIY_VOSITALAR: '1500',
  OLDINDAN_TOLOV: '2000',
  TOLANMAGAN_ISH_HAQI: '2100',
  BANK_KREDITI: '2200',
  INVESTOR_KAPITALI: '3000',
  TAQSIMLANMAGAN_FOYDA: '3900',
  OQUV_DAROMADI: '4000',
  ISH_HAQI_XARAJATI: '5000',
  IJARA: '5100',
  KOMMUNAL: '5200',
  MARKETING: '5300',
  KREDIT_FOIZI: '5400',
} as const;

export const ACCOUNTS: readonly Account[] = [
  { code: A.KASSA, name: 'Kassa', type: 'asset' },
  { code: A.BANK, name: 'Bank hisobi', type: 'asset' },
  { code: A.ASOSIY_VOSITALAR, name: 'Asosiy vositalar', type: 'asset' },
  { code: A.OLDINDAN_TOLOV, name: 'Oldindan to\'langan darslar', type: 'liability' },
  { code: A.TOLANMAGAN_ISH_HAQI, name: 'To\'lanmagan ish haqi', type: 'liability' },
  { code: A.BANK_KREDITI, name: 'Bank krediti', type: 'liability' },
  { code: A.INVESTOR_KAPITALI, name: 'Investor kapitali', type: 'equity' },
  { code: A.TAQSIMLANMAGAN_FOYDA, name: 'Taqsimlanmagan foyda', type: 'equity' },
  { code: A.OQUV_DAROMADI, name: 'O\'quv daromadi', type: 'revenue' },
  { code: A.ISH_HAQI_XARAJATI, name: 'Ish haqi xarajati', type: 'expense' },
  { code: A.IJARA, name: 'Ijara', type: 'expense' },
  { code: A.KOMMUNAL, name: 'Kommunal', type: 'expense' },
  { code: A.MARKETING, name: 'Marketing', type: 'expense' },
  { code: A.KREDIT_FOIZI, name: 'Kredit foizi', type: 'expense' },
];

const BY_CODE = new Map<string, Account>(ACCOUNTS.map((a) => [a.code, a]));

export const CASH_ACCOUNTS = [A.KASSA, A.BANK] as const;

export const isCash = (code: string): boolean => (CASH_ACCOUNTS as readonly string[]).includes(code);

export function accountExists(code: string): boolean {
  return BY_CODE.has(code);
}

export function getAccount(code: string): Account {
  const account = BY_CODE.get(code);
  if (!account) throw new Error(`Noma'lum hisob kodi: ${code}`);
  return account;
}

export function accountType(code: string): AccountType {
  return getAccount(code).type;
}

export function accountName(code: string): string {
  return getAccount(code).name;
}

/**
 * Normal qoldiq tomoni: aktiv va xarajat — debet, majburiyat/kapital/daromad — kredit.
 * balanceAsOf() shu ishoraga qarab (debit − credit) yoki (credit − debit) ni oladi,
 * shuning uchun barcha qoldiqlar "musbat = normal holat" ma'nosini beradi.
 */
export function normalBalance(code: string): 'debit' | 'credit' {
  const type = accountType(code);
  return type === 'asset' || type === 'expense' ? 'debit' : 'credit';
}

/** Hisob turiga mos ishorali qoldiq. */
export function signedBalance(code: string, debit: Tiyin, credit: Tiyin): Tiyin {
  return normalBalance(code) === 'debit' ? debit - credit : credit - debit;
}

export const REVENUE_ACCOUNTS: readonly string[] = ACCOUNTS.filter((a) => a.type === 'revenue').map(
  (a) => a.code,
);
export const EXPENSE_ACCOUNTS: readonly string[] = ACCOUNTS.filter((a) => a.type === 'expense').map(
  (a) => a.code,
);
export const ASSET_ACCOUNTS: readonly string[] = ACCOUNTS.filter((a) => a.type === 'asset').map(
  (a) => a.code,
);
export const LIABILITY_ACCOUNTS: readonly string[] = ACCOUNTS.filter(
  (a) => a.type === 'liability',
).map((a) => a.code);
export const EQUITY_ACCOUNTS: readonly string[] = ACCOUNTS.filter((a) => a.type === 'equity').map(
  (a) => a.code,
);

export const isRevenue = (code: string): boolean => accountType(code) === 'revenue';
export const isExpense = (code: string): boolean => accountType(code) === 'expense';

/**
 * 3900 (Taqsimlanmagan foyda) — faqat closing entry tegadigan hisob.
 * Shu qoida tufayli "sof foyda === Δ3900" tekshiruvi mazmunli bo'ladi:
 * agar biznes provodkalari ham 3900 ga yozsa, tenglik avtomatik chiqib qolardi
 * va hech narsani isbotlamas edi.
 */
export const RETAINED_EARNINGS = A.TAQSIMLANMAGAN_FOYDA;

/** Closing entry'da faqat shu hisoblar qatnashishi mumkin. */
export function isClosingAllowed(code: string): boolean {
  return code === RETAINED_EARNINGS || isRevenue(code) || isExpense(code);
}
