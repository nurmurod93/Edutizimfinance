import { Fragment, useCallback, useEffect, useState } from 'react';
import { api, type Account, type JournalItem, type ListResponse, type PeriodInfo } from '../api';
import { cfLabel, sums } from '../format';
import { Btn, Card, Empty, Msg } from '../ui';

const SOURCE_TYPES = [
  'student_payment',
  'revenue_recognition',
  'salary_accrual',
  'salary_payment',
  'overhead_payment',
  'cash_collection',
  'capital_contribution',
  'loan_received',
  'loan_payment',
  'equipment_purchase',
  'prepayment_refund',
  'month_close',
];

const PAGE = 25;

export function Journal({
  periods,
  accounts,
  onChanged,
}: {
  periods: PeriodInfo[];
  accounts: Account[];
  onChanged: () => void;
}) {
  const [period, setPeriod] = useState('');
  const [account, setAccount] = useState('');
  const [sourceType, setSourceType] = useState('');
  const [q, setQ] = useState('');
  const [skip, setSkip] = useState(0);

  const [data, setData] = useState<ListResponse<JournalItem> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(PAGE), skip: String(skip) });
    if (period) params.set('period', period);
    if (account) params.set('account', account);
    if (sourceType) params.set('sourceType', sourceType);
    if (q) params.set('q', q);
    try {
      setData(await api.get<ListResponse<JournalItem>>(`/api/journal?${params}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [period, account, sourceType, q, skip]);

  useEffect(() => {
    void load();
  }, [load]);

  async function reverse(entry: JournalItem) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await api.post(`/api/journal/${entry._id}/reverse`, {});
      setNotice(`Storno yozildi: «${entry.description}» bekor qilindi.`);
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const total = data?.total ?? 0;

  return (
    <Card
      title="Jurnal"
      subtitle="Provodkalar tahrirlanmaydi va o’chirilmaydi — xato faqat STORNO bilan yopiladi"
    >
      <div className="toolbar inset">
        <select value={period} onChange={(e) => { setPeriod(e.target.value); setSkip(0); }}>
          <option value="">barcha oylar</option>
          {periods.map((p) => (
            <option key={p.period} value={p.period}>{p.period}</option>
          ))}
        </select>
        <select value={account} onChange={(e) => { setAccount(e.target.value); setSkip(0); }}>
          <option value="">barcha hisoblar</option>
          {accounts.map((a) => (
            <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
          ))}
        </select>
        <select value={sourceType} onChange={(e) => { setSourceType(e.target.value); setSkip(0); }}>
          <option value="">barcha turlar</option>
          {SOURCE_TYPES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <input
          placeholder="izoh bo’yicha qidirish…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setSkip(0); }}
        />
        <span className="muted">{total} ta provodka</span>
      </div>

      {error && <Msg kind="error">Xato: {error}</Msg>}
      {notice && <Msg kind="ok">{notice}</Msg>}

      {data && data.items.length === 0 && <Empty>Bu filtr bo’yicha provodka topilmadi.</Empty>}

      <table className="list">
        <thead>
          <tr>
            <th>Sana</th>
            <th>Tur</th>
            <th>Izoh</th>
            <th className="num">Summa</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data?.items.map((entry) => (
            <Fragment key={entry._id}>
              <tr
                className={`clickable ${entry.entryType === 'closing' ? 'closing' : ''}`}
                onClick={() => setOpen(open === entry._id ? null : entry._id)}
              >
                <td className="mono">{entry.date}</td>
                <td>
                  {entry.sourceType}
                  {entry.entryType === 'closing' && <span className="tag">closing</span>}
                  {entry.reversalOf && <span className="tag warn">storno</span>}
                  {entry.reversed && <span className="tag muted-tag">bekor qilingan</span>}
                </td>
                <td>{entry.description}</td>
                <td className="num">{sums(entry.totalDebit)}</td>
                <td className="num">
                  {entry.entryType === 'business' && !entry.reversed && (
                    <Btn
                      kind="danger"
                      disabled={busy}
                      onClick={() => void reverse(entry)}
                    >
                      Storno
                    </Btn>
                  )}
                </td>
              </tr>
              {open === entry._id && (
                <tr className="lines">
                  <td colSpan={5}>
                    <table className="sub">
                      <thead>
                        <tr>
                          <th>Hisob</th>
                          <th className="num">Debet</th>
                          <th className="num">Kredit</th>
                          <th>Pul oqimi toifasi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entry.lines.map((line, i) => (
                          <tr key={i}>
                            <td className="mono">{line.accountCode}</td>
                            <td className="num">{line.debit ? sums(line.debit) : ''}</td>
                            <td className="num">{line.credit ? sums(line.credit) : ''}</td>
                            <td>
                              {line.cf ? `${line.cf} · ${cfLabel(line.cfLabel ?? '')}` : <span className="muted">—</span>}
                            </td>
                          </tr>
                        ))}
                        <tr className="strong">
                          <td>Jami</td>
                          <td className="num">{sums(entry.lines.reduce((a, l) => a + l.debit, 0))}</td>
                          <td className="num">{sums(entry.lines.reduce((a, l) => a + l.credit, 0))}</td>
                          <td className="ok-text">Σdebet = Σkredit ✓</td>
                        </tr>
                      </tbody>
                    </table>
                    <p className="muted mono small">id: {entry._id} · period: {entry.period}
                      {entry.sourceId ? ` · sourceId: ${entry.sourceId}` : ''}</p>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      <div className="toolbar inset">
        <Btn disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - PAGE))}>← oldingi</Btn>
        <span className="muted">
          {total === 0 ? 0 : skip + 1}–{Math.min(skip + PAGE, total)} / {total}
        </span>
        <Btn disabled={skip + PAGE >= total} onClick={() => setSkip(skip + PAGE)}>keyingi →</Btn>
      </div>
    </Card>
  );
}
