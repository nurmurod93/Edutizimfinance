import { useState } from 'react';
import { api, type PeriodInfo, type ReconcileReport } from '../api';
import { sums } from '../format';
import { Btn, Card, Empty, Msg } from '../ui';

/**
 * Oylarni yopish / qayta ochish va reconcile.
 *
 * Yopilgan oyga provodka yozib bo'lmaydi (server 409 qaytaradi) — chunki closing entry
 * eski raqamlar bo'yicha yozilgan bo'lardi va «sof foyda = Δ3900» buzilardi.
 * Tartib: qayta och → tuzat → qayta yop.
 */
export function Periods({ periods, onChanged }: { periods: PeriodInfo[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [report, setReport] = useState<ReconcileReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [newPeriod, setNewPeriod] = useState('');

  async function act(period: string, action: 'close' | 'reopen') {
    setBusy(period);
    setError(null);
    setNotice(null);
    try {
      if (action === 'close') {
        const result = await api.post<{ netProfit: number; closed: boolean; note?: string }>(
          `/api/periods/${period}/close`,
        );
        setNotice(
          result.closed
            ? `${period} yopildi. Sof foyda: ${sums(result.netProfit)} so'm — 3900 ga ko'chirildi.`
            : `${period}: ${result.note}`,
        );
      } else {
        await api.del(`/api/periods/${period}/close`);
        setNotice(`${period} qayta ochildi. Tuzatishdan keyin qayta yoping.`);
      }
      onChanged();
      setReport(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reconcile() {
    setChecking(true);
    setError(null);
    try {
      setReport(await api.get<ReconcileReport>('/api/reconcile'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const openMonths = periods.filter((p) => !p.closed);

  return (
    <div className="grid two">
      <Card
        title="Oylar"
        subtitle="Yopilgan oyga yangi provodka yozilmaydi — avval qayta oching"
      >
        {error && <Msg kind="error">Xato: {error}</Msg>}
        {notice && <Msg kind="ok">{notice}</Msg>}
        {openMonths.length > 0 && (
          <Msg kind="warn">
            {openMonths.length} ta oy yopilmagan ({openMonths.map((p) => p.period).join(', ')}).
            Agar o’sha oyda daromad yoki xarajat bo’lsa, reconcile uni farq deb ko’rsatadi —
            yopganingizdan keyin toza bo’ladi. Faqat pul harakati bo’lgan oyda (masalan yalpi
            to’lov) yopiladigan narsa yo’q, closing entry ham yozilmaydi.
          </Msg>
        )}

        <div className="toolbar inset">
          <input
            placeholder="yangi oy: YYYY-MM"
            value={newPeriod}
            onChange={(e) => setNewPeriod(e.target.value)}
          />
          <Btn
            kind="primary"
            disabled={!/^\d{4}-(0[1-9]|1[0-2])$/.test(newPeriod) || busy !== null}
            onClick={() => void act(newPeriod, 'close')}
          >
            Shu oyni yopish
          </Btn>
        </div>

        {periods.length === 0 && <Empty>Hali provodka yo’q.</Empty>}

        <table className="list">
          <thead>
            <tr>
              <th>Oy</th>
              <th>Oxirgi kun</th>
              <th>Holat</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...periods].reverse().map((p) => (
              <tr key={p.period}>
                <td className="mono">{p.period}</td>
                <td className="mono muted">{p.lastDay}</td>
                <td>
                  {p.closed ? (
                    <span className="tag ok-tag">yopilgan</span>
                  ) : (
                    <span className="tag warn">ochiq</span>
                  )}
                </td>
                <td className="num nowrap">
                  {p.closed ? (
                    <Btn kind="danger" disabled={busy !== null} onClick={() => void act(p.period, 'reopen')}>
                      Qayta ochish
                    </Btn>
                  ) : (
                    <Btn kind="primary" disabled={busy !== null} onClick={() => void act(p.period, 'close')}>
                      Yopish
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card
        title="Reconcile"
        subtitle="Uchala tenglik va oltita invariant"
        actions={
          <Btn kind="primary" disabled={checking} onClick={() => void reconcile()}>
            {checking ? 'Tekshirilmoqda…' : 'Tekshirish'}
          </Btn>
        }
      >
        {!report && (
          <p className="muted empty">
            «Tekshirish» tugmasini bosing. Bu <code>npm run reconcile</code> bilan bir xil kod —
            bazadagi hamma oy bo’yicha uchala tenglikni hisoblaydi.
          </p>
        )}
        {report && (
          <>
            <p className={report.clean ? 'verdict ok' : 'verdict fail'}>
              {report.clean ? 'NATIJA: TOZA ✓' : 'NATIJA: FARQ TOPILDI ✗'}
              <span className="muted"> · {report.elapsedMs.toFixed(0)} ms</span>
            </p>
            <pre className="report">{report.text}</pre>
          </>
        )}
      </Card>
    </div>
  );
}
