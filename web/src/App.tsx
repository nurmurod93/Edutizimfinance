import { useEffect, useState } from 'react';
import { cfLabel, sums } from './format';

// ─── API tiplari (backend qaytaradigan shakl) ────────────────────────────────
interface PeriodInfo {
  period: string;
  lastDay: string;
}

interface Pnl {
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

interface CashFlowSection {
  net: number;
  inflows: Record<string, number>;
  outflows: Record<string, number>;
}

interface CashFlow {
  period: string;
  opening: number;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  transfersNet: number;
  netChange: number;
  closing: number;
}

interface BalanceSheet {
  asOf: string;
  assets: { cash: number; bank: number; fixedAssets: number; total: number };
  liabilities: {
    deferredRevenue: number;
    accruedSalaries: number;
    loanPrincipal: number;
    total: number;
  };
  equity: {
    investorCapital: number;
    retainedEarnings: number;
    currentPeriodEarnings: number;
    total: number;
  };
  check: number;
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body as T;
}

// ─── Kichik komponentlar ─────────────────────────────────────────────────────
function Row({
  label,
  value,
  indent = 0,
  strong = false,
}: {
  label: string;
  value: number;
  indent?: number;
  strong?: boolean;
}) {
  return (
    <tr className={strong ? 'strong' : undefined}>
      <td style={{ paddingLeft: 12 + indent * 18 }}>{label}</td>
      <td className="num">{sums(value)}</td>
    </tr>
  );
}

function GroupRow({ label }: { label: string }) {
  return (
    <tr className="group">
      <td colSpan={2}>{label}</td>
    </tr>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {subtitle && <p className="subtitle">{subtitle}</p>}
      <table>
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

function Flows({ section, name }: { section: CashFlowSection; name: string }) {
  const inflows = Object.entries(section.inflows);
  const outflows = Object.entries(section.outflows);
  return (
    <>
      <GroupRow label={name} />
      {inflows.map(([key, value]) => (
        <Row key={`in-${key}`} label={`kirim · ${cfLabel(key)}`} value={value} indent={1} />
      ))}
      {outflows.map(([key, value]) => (
        <Row key={`out-${key}`} label={`chiqim · ${cfLabel(key)}`} value={-value} indent={1} />
      ))}
      {inflows.length === 0 && outflows.length === 0 && (
        <tr>
          <td style={{ paddingLeft: 30 }} className="muted">
            harakat yo’q
          </td>
          <td className="num muted">0</td>
        </tr>
      )}
      <Row label="Netto" value={section.net} indent={1} strong />
    </>
  );
}

// ─── Sahifa ──────────────────────────────────────────────────────────────────
export function App() {
  const [periods, setPeriods] = useState<PeriodInfo[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [pnl, setPnl] = useState<Pnl | null>(null);
  const [cash, setCash] = useState<CashFlow | null>(null);
  const [balance, setBalance] = useState<BalanceSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getJson<{ periods: PeriodInfo[] }>('/api/periods')
      .then((data) => {
        setPeriods(data.periods);
        // Oxirgi oy — odatda eng qiziqarlisi.
        setSelected(data.periods[data.periods.length - 1]?.period ?? '');
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!selected) return;
    // Balans sanasi — tanlangan oyning oxirgi kuni. Serverdan kelgan tayyor
    // qiymat ishlatiladi (brauzerda sana hisoblanmaydi — timezone bug'i bo'lmasin).
    const lastDay = periods.find((p) => p.period === selected)?.lastDay;
    if (!lastDay) return;

    setLoading(true);
    setError(null);
    Promise.all([
      getJson<Pnl>(`/api/reports/pnl?period=${selected}`),
      getJson<CashFlow>(`/api/reports/cash-flow?period=${selected}`),
      getJson<BalanceSheet>(`/api/reports/balance-sheet?asOf=${lastDay}`),
    ])
      .then(([p, c, b]) => {
        setPnl(p);
        setCash(c);
        setBalance(b);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [selected, periods]);

  return (
    <main>
      <header>
        <h1>EduTizim — Moliya hisobotlari</h1>
        <label>
          Oy:{' '}
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            {periods.map((p) => (
              <option key={p.period} value={p.period}>
                {p.period}
              </option>
            ))}
          </select>
        </label>
        <span className="hint">summalar so’mda</span>
      </header>

      {error && <p className="error">Xato: {error}</p>}
      {loading && <p className="muted">Yuklanmoqda…</p>}

      <div className="grid">
        {pnl && (
          <Card title="Foyda va zarar" subtitle={pnl.period}>
            <GroupRow label="Daromad" />
            <Row label="O’quv daromadi" value={pnl.revenue.tuition} indent={1} />
            <Row label="Jami daromad" value={pnl.revenue.total} indent={1} strong />
            <GroupRow label="Xarajatlar" />
            <Row label="Ish haqi" value={pnl.expenses.salaries} indent={1} />
            <Row label="Ijara" value={pnl.expenses.rent} indent={1} />
            <Row label="Kommunal" value={pnl.expenses.utilities} indent={1} />
            <Row label="Marketing" value={pnl.expenses.marketing} indent={1} />
            <Row label="Kredit foizi" value={pnl.expenses.loan_interest} indent={1} />
            <Row label="Jami xarajat" value={pnl.expenses.total} indent={1} strong />
            <Row label="Sof foyda" value={pnl.netProfit} strong />
          </Card>
        )}

        {cash && (
          <Card title="Pul oqimi" subtitle={cash.period}>
            <Row label="Oy boshidagi pul" value={cash.opening} strong />
            <Flows section={cash.operating} name="Operatsion faoliyat" />
            <Flows section={cash.investing} name="Investitsion faoliyat" />
            <Flows section={cash.financing} name="Moliyaviy faoliyat" />
            <Row label="Sof o’zgarish" value={cash.netChange} strong />
            <Row label="Oy oxiridagi pul" value={cash.closing} strong />
          </Card>
        )}

        {balance && (
          <Card title="Balans" subtitle={balance.asOf}>
            <GroupRow label="Aktivlar" />
            <Row label="Kassa" value={balance.assets.cash} indent={1} />
            <Row label="Bank hisobi" value={balance.assets.bank} indent={1} />
            <Row label="Asosiy vositalar" value={balance.assets.fixedAssets} indent={1} />
            <Row label="Jami aktivlar" value={balance.assets.total} indent={1} strong />

            <GroupRow label="Majburiyatlar" />
            <Row label="Oldindan to’langan darslar" value={balance.liabilities.deferredRevenue} indent={1} />
            <Row label="To’lanmagan ish haqi" value={balance.liabilities.accruedSalaries} indent={1} />
            <Row label="Bank krediti" value={balance.liabilities.loanPrincipal} indent={1} />
            <Row label="Jami majburiyatlar" value={balance.liabilities.total} indent={1} strong />

            <GroupRow label="Kapital" />
            <Row label="Investor kapitali" value={balance.equity.investorCapital} indent={1} />
            <Row label="Taqsimlanmagan foyda" value={balance.equity.retainedEarnings} indent={1} />
            <Row label="Joriy davr foydasi" value={balance.equity.currentPeriodEarnings} indent={1} />
            <Row label="Jami kapital" value={balance.equity.total} indent={1} strong />

            <tr className={balance.check === 0 ? 'check ok' : 'check fail'}>
              <td colSpan={2}>
                Aktivlar − (Majburiyatlar + Kapital) = {sums(balance.check)}{' '}
                {balance.check === 0 ? '✓' : '✗'}
              </td>
            </tr>
          </Card>
        )}
      </div>
    </main>
  );
}
