import { useCallback, useEffect, useState } from 'react';
import { api, type Account, type PeriodInfo } from './api';
import { Events } from './pages/Events';
import { Journal } from './pages/Journal';
import { Periods } from './pages/Periods';
import { Reference } from './pages/Reference';
import { Reports } from './pages/Reports';
import { Msg } from './ui';

const TABS = [
  { key: 'reports', label: 'Hisobotlar' },
  { key: 'events', label: 'Hodisalar' },
  { key: 'journal', label: 'Jurnal' },
  { key: 'reference', label: 'Ma’lumotnoma' },
  { key: 'periods', label: 'Oylar va reconcile' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export function App() {
  const [tab, setTab] = useState<TabKey>('reports');
  const [periods, setPeriods] = useState<PeriodInfo[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Ledger o'zgarganda hamma sahifa qayta yuklansin.
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    Promise.all([
      api.get<{ periods: PeriodInfo[] }>('/api/periods'),
      api.get<{ accounts: Account[] }>('/api/accounts'),
    ])
      .then(([p, a]) => {
        setPeriods(p.periods);
        setAccounts(a.accounts);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [version]);

  return (
    <main>
      <header>
        <h1>EduTizim — Moliya moduli</h1>
        <span className="hint">summalar so’mda · API tiyinda</span>
      </header>

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>

      {error && <Msg kind="error">API bilan bog’lanib bo’lmadi: {error}</Msg>}

      {tab === 'reports' && <Reports periods={periods} reloadKey={version} />}
      {tab === 'events' && <Events onChanged={refresh} />}
      {tab === 'journal' && <Journal periods={periods} accounts={accounts} onChanged={refresh} />}
      {tab === 'reference' && <Reference onChanged={refresh} />}
      {tab === 'periods' && <Periods periods={periods} onChanged={refresh} />}
    </main>
  );
}
