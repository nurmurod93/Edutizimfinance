import { useState } from 'react';
import { api, type JournalItem } from '../api';
import { cfLabel, sums } from '../format';
import { Btn, Card, Field, Msg } from '../ui';

/**
 * Biznes hodisalari — texnik topshiriqning 6-bo'limi. Har biri bitta provodka yozadi.
 * Formada summa SO'MDA kiritiladi, API'ga TIYINDA yuboriladi.
 */
type FieldKind = 'money' | 'cash' | 'overheadKind' | 'int' | 'text';

interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
}

interface EventSpec {
  path: string;
  name: string;
  provodka: string;
  fields: FieldSpec[];
}

const money = (key: string, label: string): FieldSpec => ({ key, label, kind: 'money', required: true });
const cash = (label = 'Pul hisobi'): FieldSpec => ({ key: 'cashAccount', label, kind: 'cash' });
const text = (key: string, label: string): FieldSpec => ({ key, label, kind: 'text' });

const EVENTS: EventSpec[] = [
  {
    path: 'student-payment',
    name: '6.1 — O’quvchi to’lovi',
    provodka: 'Dr 1000/1010 (cf: operating) → Cr 2000',
    fields: [money('amount', 'Summa'), cash(), { key: 'months', label: 'Necha oyga', kind: 'int' }, text('studentId', 'O’quvchi id')],
  },
  {
    path: 'revenue-recognition',
    name: '6.2 — Daromadni tan olish',
    provodka: 'Dr 2000 → Cr 4000  (pul harakati yo’q)',
    fields: [money('amount', 'Shu oy ulushi'), text('studentId', 'O’quvchi id')],
  },
  {
    path: 'salary-accrual',
    name: '6.3 — Ish haqi hisoblash',
    provodka: 'Dr 5000 → Cr 2100  (pul harakati yo’q)',
    fields: [money('amount', 'Oylik summa'), text('employeeId', 'Xodim id')],
  },
  {
    path: 'salary-payment',
    name: '6.4 — Ish haqi to’lash',
    provodka: 'Dr 2100 → Cr 1010 (cf: operating)  ·  P&L’ga ta’siri yo’q',
    fields: [money('amount', 'Summa'), cash(), text('employeeId', 'Xodim id')],
  },
  {
    path: 'overhead',
    name: '6.5 — Ijara / kommunal / marketing',
    provodka: 'Dr 5100/5200/5300 → Cr 1000/1010 (cf: operating)',
    fields: [money('amount', 'Summa'), { key: 'kind', label: 'Turi', kind: 'overheadKind', required: true }, cash()],
  },
  {
    path: 'cash-collection',
    name: '6.6 — Inkassatsiya',
    provodka: 'Dr 1010 → Cr 1000  (ikkalasi ham cf: transfer, netto 0)',
    fields: [money('amount', 'Summa')],
  },
  {
    path: 'capital-contribution',
    name: '6.7 — Investor kapitali',
    provodka: 'Dr 1010 (cf: financing) → Cr 3000  ·  daromad EMAS',
    fields: [money('amount', 'Summa'), cash(), text('investorId', 'Investor id')],
  },
  {
    path: 'loan-received',
    name: '6.8 — Kredit olish',
    provodka: 'Dr 1010 (cf: financing) → Cr 2200',
    fields: [money('amount', 'Summa'), cash(), text('loanId', 'Kredit id')],
  },
  {
    path: 'loan-payment',
    name: '6.9 — Kredit to’lovi',
    provodka: 'Dr 2200 + Dr 5400 → Cr 1010 ×2 (financing + operating)',
    fields: [money('principal', 'Asosiy qarz'), money('interest', 'Foiz'), cash(), text('loanId', 'Kredit id')],
  },
  {
    path: 'equipment-purchase',
    name: '6.10 — Jihoz xaridi',
    provodka: 'Dr 1500 → Cr 1010 (cf: investing)  ·  xarajat EMAS',
    fields: [money('amount', 'Summa'), cash()],
  },
  {
    path: 'prepayment-refund',
    name: '6.11 — Oldindan to’lovni qaytarish',
    provodka: 'Dr 2000 → Cr 1000/1010 (cf: operating)',
    fields: [money('amount', 'Qaytariladigan summa'), cash(), text('studentId', 'O’quvchi id')],
  },
];

/** "1 800 000" yoki "1800000.50" → tiyin. */
function toTiyin(input: string): number {
  const cleaned = input.replace(/[\s ]/g, '').replace(',', '.');
  const value = Number(cleaned);
  if (!Number.isFinite(value)) throw new Error(`Summa noto’g’ri: «${input}»`);
  const tiyin = Math.round(value * 100);
  if (!Number.isSafeInteger(tiyin)) throw new Error(`Summa juda katta: «${input}»`);
  return tiyin;
}

const today = () => new Date().toISOString().slice(0, 10);

export function Events({ onChanged }: { onChanged: () => void }) {
  const [spec, setSpec] = useState<EventSpec>(EVENTS[0]);
  const [date, setDate] = useState(today());
  const [values, setValues] = useState<Record<string, string>>({ cashAccount: '1010', kind: 'rent' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState<JournalItem | null>(null);

  const set = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  async function submit() {
    setBusy(true);
    setError(null);
    setPosted(null);
    try {
      const payload: Record<string, unknown> = { date };
      for (const field of spec.fields) {
        const raw = (values[field.key] ?? '').trim();
        if (field.kind === 'money') {
          if (!raw && field.required) throw new Error(`«${field.label}» to’ldirilishi kerak`);
          payload[field.key] = raw ? toTiyin(raw) : 0;
        } else if (field.kind === 'int') {
          if (raw) payload[field.key] = Number(raw);
        } else if (field.kind === 'cash') {
          payload.cashAccount = values.cashAccount ?? '1010';
        } else if (field.kind === 'overheadKind') {
          payload.kind = values.kind ?? 'rent';
        } else if (raw) {
          payload[field.key] = raw;
        }
      }
      const result = await api.post<{ entry: JournalItem }>(`/api/events/${spec.path}`, payload);
      setPosted(result.entry);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid two">
      <Card title="Yangi hodisa" subtitle="Har bir hodisa bitta balanslashgan provodka yozadi">
        <div className="form">
          <Field label="Hodisa turi">
            <select
              value={spec.path}
              onChange={(e) => {
                setSpec(EVENTS.find((x) => x.path === e.target.value) ?? EVENTS[0]);
                setPosted(null);
                setError(null);
              }}
            >
              {EVENTS.map((e) => (
                <option key={e.path} value={e.path}>{e.name}</option>
              ))}
            </select>
          </Field>

          <p className="provodka mono">{spec.provodka}</p>

          <Field label="Sana" hint="(UTC, YYYY-MM-DD)">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>

          {spec.fields.map((field) => (
            <Field
              key={field.key}
              label={field.label}
              hint={field.kind === 'money' ? '(so’mda)' : undefined}
            >
              {field.kind === 'cash' ? (
                <select value={values.cashAccount ?? '1010'} onChange={(e) => set('cashAccount', e.target.value)}>
                  <option value="1010">1010 — Bank hisobi</option>
                  <option value="1000">1000 — Kassa</option>
                </select>
              ) : field.kind === 'overheadKind' ? (
                <select value={values.kind ?? 'rent'} onChange={(e) => set('kind', e.target.value)}>
                  <option value="rent">Ijara (5100)</option>
                  <option value="utilities">Kommunal (5200)</option>
                  <option value="marketing">Marketing (5300)</option>
                </select>
              ) : (
                <input
                  inputMode={field.kind === 'money' || field.kind === 'int' ? 'decimal' : 'text'}
                  placeholder={field.kind === 'money' ? '600 000' : ''}
                  value={values[field.key] ?? ''}
                  onChange={(e) => set(field.key, e.target.value)}
                />
              )}
            </Field>
          ))}

          <Btn kind="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Yozilmoqda…' : 'Provodkani yozish'}
          </Btn>
        </div>

        {error && <Msg kind="error">{error}</Msg>}
      </Card>

      <Card title="Natija" subtitle={posted ? `${posted.period} · ${posted.sourceType}` : 'hali yozilmagan'}>
        {!posted && (
          <p className="muted empty">
            Chapdagi formani to’ldiring. Yozilgan provodka shu yerda ko’rinadi —
            Σdebet va Σkredit teng bo’lishi kerak.
          </p>
        )}
        {posted && (
          <>
            <table className="sub">
              <thead>
                <tr>
                  <th>Hisob</th>
                  <th className="num">Debet</th>
                  <th className="num">Kredit</th>
                  <th>Pul oqimi</th>
                </tr>
              </thead>
              <tbody>
                {posted.lines.map((line, i) => (
                  <tr key={i}>
                    <td className="mono">{line.accountCode}</td>
                    <td className="num">{line.debit ? sums(line.debit) : ''}</td>
                    <td className="num">{line.credit ? sums(line.credit) : ''}</td>
                    <td>{line.cf ? `${line.cf} · ${cfLabel(line.cfLabel ?? '')}` : <span className="muted">—</span>}</td>
                  </tr>
                ))}
                <tr className="strong">
                  <td>Jami</td>
                  <td className="num">{sums(posted.lines.reduce((a, l) => a + l.debit, 0))}</td>
                  <td className="num">{sums(posted.lines.reduce((a, l) => a + l.credit, 0))}</td>
                  <td className="ok-text">teng ✓</td>
                </tr>
              </tbody>
            </table>
            <p className="muted small">{posted.description}</p>
          </>
        )}
      </Card>
    </div>
  );
}
