import { useEffect, useState } from 'react';
import { api, type BalanceSheet, type CashFlow, type PeriodInfo, type Pnl } from '../api';
import { cfLabel, sums } from '../format';
import { Card, Empty, GroupRow, Msg, Row } from '../ui';

function Flows({ section, name }: { section: CashFlow['operating']; name: string }) {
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

export function Reports({ periods, reloadKey }: { periods: PeriodInfo[]; reloadKey: number }) {
  const [selected, setSelected] = useState('');
  const [pnl, setPnl] = useState<Pnl | null>(null);
  const [cash, setCash] = useState<CashFlow | null>(null);
  const [balance, setBalance] = useState<BalanceSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (periods.length === 0) return;
    if (!periods.some((p) => p.period === selected)) {
      setSelected(periods[periods.length - 1].period);
    }
  }, [periods, selected]);

  const info = periods.find((p) => p.period === selected);

  useEffect(() => {
    if (!info) return;
    setLoading(true);
    setError(null);
    Promise.all([
      api.get<Pnl>(`/api/reports/pnl?period=${info.period}`),
      api.get<CashFlow>(`/api/reports/cash-flow?period=${info.period}`),
      api.get<BalanceSheet>(`/api/reports/balance-sheet?asOf=${info.lastDay}`),
    ])
      .then(([p, c, b]) => {
        setPnl(p);
        setCash(c);
        setBalance(b);
      })
      .catch((e: Error) => {
        setError(e.message);
        setPnl(null);
        setCash(null);
        setBalance(null);
      })
      .finally(() => setLoading(false));
  }, [info?.period, info?.lastDay, reloadKey]);

  if (periods.length === 0) {
    return <Empty>Baza bo’sh. `npm run seed` ni ishga tushiring yoki «Hodisalar» sahifasidan provodka qo’shing.</Empty>;
  }

  return (
    <>
      <div className="toolbar">
        <label>
          Oy:{' '}
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            {periods.map((p) => (
              <option key={p.period} value={p.period}>
                {p.period} {p.closed ? '' : '— ochiq'}
              </option>
            ))}
          </select>
        </label>
        {info && !info.closed && (
          <Msg kind="warn">
            Bu oy yopilmagan — «sof foyda = Δ3900» tenglamasi hali bajarilmaydi. «Oylar»
            sahifasidan yoping.
          </Msg>
        )}
        {loading && <span className="muted">yuklanmoqda…</span>}
      </div>

      {error && <Msg kind="error">Xato: {error}</Msg>}

      <div className="grid">
        {pnl && (
          <Card title="Foyda va zarar" subtitle={pnl.period}>
            <table>
              <tbody>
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
              </tbody>
            </table>
          </Card>
        )}

        {cash && (
          <Card title="Pul oqimi" subtitle={cash.period}>
            <table>
              <tbody>
                <Row label="Oy boshidagi pul" value={cash.opening} strong />
                <Flows section={cash.operating} name="Operatsion faoliyat" />
                <Flows section={cash.investing} name="Investitsion faoliyat" />
                <Flows section={cash.financing} name="Moliyaviy faoliyat" />
                <Row label="Sof o’zgarish" value={cash.netChange} strong />
                <Row label="Oy oxiridagi pul" value={cash.closing} strong />
              </tbody>
            </table>
          </Card>
        )}

        {balance && (
          <Card title="Balans" subtitle={balance.asOf}>
            <table>
              <tbody>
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
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </>
  );
}
