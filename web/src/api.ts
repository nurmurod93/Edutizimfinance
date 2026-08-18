/**
 * API bilan ishlash. Summalar API'da HAR DOIM TIYINDA yuriladi;
 * so'm ↔ tiyin konversiyasi faqat forma darajasida bo'ladi.
 */

export interface ApiError {
  error: string;
}

async function request<T>(method: string, path: string, payload?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Javob JSON emas (HTTP ${response.status}): ${text.slice(0, 120)}`);
  }
  if (!response.ok) {
    throw new Error((parsed as ApiError)?.error ?? `HTTP ${response.status}`);
  }
  return parsed as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, payload?: unknown) => request<T>('POST', path, payload ?? {}),
  patch: <T>(path: string, payload: unknown) => request<T>('PATCH', path, payload),
  del: <T>(path: string) => request<T>('DELETE', path),
};

// ─── Tiplar ──────────────────────────────────────────────────────────────────

export interface PeriodInfo {
  period: string;
  lastDay: string;
  closed: boolean;
}

export interface Account {
  code: string;
  name: string;
  type: string;
  isCash: boolean;
}

export interface Pnl {
  period: string;
  revenue: { tuition: number; total: number };
  expenses: {
    salaries: number;
    rent: number;
    utilities: number;
    marketing: number;
    loan_interest: number;
    total: number;
  };
  netProfit: number;
}

export interface CashFlowSection {
  net: number;
  inflows: Record<string, number>;
  outflows: Record<string, number>;
}

export interface CashFlow {
  period: string;
  opening: number;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  transfersNet: number;
  netChange: number;
  closing: number;
}

export interface BalanceSheet {
  asOf: string;
  assets: { cash: number; bank: number; fixedAssets: number; total: number };
  liabilities: { deferredRevenue: number; accruedSalaries: number; loanPrincipal: number; total: number };
  equity: {
    investorCapital: number;
    retainedEarnings: number;
    currentPeriodEarnings: number;
    total: number;
  };
  check: number;
}

export interface JournalLine {
  accountCode: string;
  debit: number;
  credit: number;
  cf?: string;
  cfLabel?: string;
}

export interface JournalItem {
  _id: string;
  date: string;
  period: string;
  entryType: 'business' | 'closing';
  sourceType: string;
  sourceId?: string;
  description: string;
  reversalOf?: string;
  lines: JournalLine[];
  totalDebit: number;
  reversed: boolean;
}

export interface Student {
  _id: string;
  name: string;
  baseFee: number;
  discountPercent: number;
  monthlyFee: number;
  paysQuarterly: boolean;
  joinedPeriod: string;
  leftPeriod?: string;
}

export interface Employee {
  _id: string;
  name: string;
  role: string;
  monthlySalary: number;
}

export interface Investor {
  _id: string;
  name: string;
  sharePercent?: number;
  startDate: string;
}

export interface Loan {
  _id: string;
  bank: string;
  principal: number;
  annualRatePercent: number;
  startDate: string;
  monthlyPayment: number;
  paymentDay: number;
}

export interface Enrollment {
  _id: string;
  studentId: string;
  period: string;
  amount: number;
}

export interface ReconcileReport {
  clean: boolean;
  periods: string[];
  entryCount: number;
  lineCount: number;
  elapsedMs: number;
  equalities: { title: string; checked: number; mismatches: unknown[]; totalDiff: number }[];
  invariants: { title: string; ok: boolean; violations: string[] }[];
  text: string;
}

export interface ListResponse<T> {
  items: T[];
  total: number;
  limit?: number;
  skip?: number;
}
