import { useCallback, useEffect, useState } from 'react';
import { api, type ListResponse } from '../api';
import { sums } from '../format';
import { Btn, Card, Empty, Msg } from '../ui';

/**
 * Ma'lumotnoma yozuvlari uchun CRUD.
 * Bu collection'lar ledger'ga TEGMAYDI — bu yerdagi o'zgarish hech qanday
 * hisobot raqamini o'zgartirmaydi. Hisobotlar faqat jurnaldan hisoblanadi.
 */

type ColKind = 'text' | 'money' | 'int' | 'bool' | 'date' | 'period';

interface Col {
  key: string;
  label: string;
  kind: ColKind;
  /** Server hisoblaydi yoki o'zgartirilmaydi. */
  readOnly?: boolean;
  /** Yaratishda majburiy. */
  required?: boolean;
  hint?: string;
}

interface Resource {
  key: string;
  path: string;
  title: string;
  note?: string;
  cols: Col[];
  searchable?: boolean;
}

const RESOURCES: Resource[] = [
  {
    key: 'students',
    path: '/api/students',
    title: 'O’quvchilar',
    note: 'monthlyFee serverda hisoblanadi: baseFee × (100 − chegirma) / 100 (net metod)',
    searchable: true,
    cols: [
      { key: '_id', label: 'id', kind: 'text', readOnly: true },
      { key: 'name', label: 'Ism', kind: 'text', required: true },
      { key: 'baseFee', label: 'Bazaviy to’lov', kind: 'money', required: true },
      { key: 'discountPercent', label: 'Chegirma %', kind: 'int' },
      { key: 'monthlyFee', label: 'Oylik (net)', kind: 'money', readOnly: true },
      { key: 'paysQuarterly', label: 'Kvartal', kind: 'bool' },
      { key: 'joinedPeriod', label: 'Kelgan oy', kind: 'period', required: true },
      { key: 'leftPeriod', label: 'Ketgan oy', kind: 'period' },
    ],
  },
  {
    key: 'employees',
    path: '/api/employees',
    title: 'Xodimlar',
    searchable: true,
    cols: [
      { key: '_id', label: 'id', kind: 'text', readOnly: true },
      { key: 'name', label: 'Ism', kind: 'text', required: true },
      { key: 'role', label: 'Lavozim', kind: 'text', required: true },
      { key: 'monthlySalary', label: 'Oylik ish haqi', kind: 'money', required: true },
    ],
  },
  {
    key: 'investors',
    path: '/api/investors',
    title: 'Investorlar',
    note: 'sharePercent ixtiyoriy — ulush kiritilgan kapitalga pro-rata hisoblanadi (DECISIONS.md)',
    cols: [
      { key: '_id', label: 'id', kind: 'text', readOnly: true },
      { key: 'name', label: 'Nomi', kind: 'text', required: true },
      { key: 'sharePercent', label: 'Ulush %', kind: 'int' },
      { key: 'startDate', label: 'Boshlangan sana', kind: 'date', required: true },
    ],
  },
  {
    key: 'loans',
    path: '/api/loans',
    title: 'Kreditlar',
    cols: [
      { key: '_id', label: 'id', kind: 'text', readOnly: true },
      { key: 'bank', label: 'Bank', kind: 'text', required: true },
      { key: 'principal', label: 'Summa', kind: 'money', required: true },
      { key: 'annualRatePercent', label: 'Yillik %', kind: 'int', required: true },
      { key: 'startDate', label: 'Sana', kind: 'date', required: true },
      { key: 'monthlyPayment', label: 'Oylik to’lov', kind: 'money', required: true },
      { key: 'paymentDay', label: 'To’lov kuni', kind: 'int', required: true },
    ],
  },
  {
    key: 'enrollments',
    path: '/api/enrollments',
    title: 'Enrollmentlar',
    note: 'TAVSIFIY yozuv — hisobot raqamlariga ta’sir qilmaydi. Daromad «Hodisalar» sahifasidagi 6.2 bilan tan olinadi.',
    cols: [
      { key: '_id', label: 'id', kind: 'text', readOnly: true },
      { key: 'studentId', label: 'O’quvchi id', kind: 'text', required: true },
      { key: 'period', label: 'Oy', kind: 'period', required: true },
      { key: 'amount', label: 'Summa', kind: 'money', required: true },
    ],
  },
];

const PAGE = 20;

type Record_ = Record<string, unknown>;

function toTiyin(input: string): number {
  const value = Number(input.replace(/[\s ]/g, '').replace(',', '.'));
  if (!Number.isFinite(value)) throw new Error(`Summa noto’g’ri: «${input}»`);
  return Math.round(value * 100);
}

function display(col: Col, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (col.kind === 'money') return sums(Number(value));
  if (col.kind === 'bool') return value ? 'ha' : 'yo’q';
  if (col.kind === 'date') return String(value).slice(0, 10);
  return String(value);
}

/** Formaga qo'yiladigan boshlang'ich matn. */
function toInput(col: Col, value: unknown): string {
  if (value === undefined || value === null) return '';
  if (col.kind === 'money') return String(Number(value) / 100);
  if (col.kind === 'date') return String(value).slice(0, 10);
  return String(value);
}

function buildPayload(cols: Col[], form: Record<string, string>, onlyChanged?: Record_): Record_ {
  const payload: Record_ = {};
  for (const col of cols) {
    if (col.readOnly) continue;
    const raw = (form[col.key] ?? '').trim();
    if (onlyChanged && toInput(col, onlyChanged[col.key]) === raw) continue;
    if (raw === '') {
      if (onlyChanged) payload[col.key] = null; // tozalash
      continue;
    }
    if (col.kind === 'money') payload[col.key] = toTiyin(raw);
    else if (col.kind === 'int') payload[col.key] = Number(raw);
    else if (col.kind === 'bool') payload[col.key] = raw === 'true' || raw === 'ha';
    else payload[col.key] = raw;
  }
  return payload;
}

function Editor({
  cols,
  initial,
  onCancel,
  onSave,
  busy,
}: {
  cols: Col[];
  initial?: Record_;
  onCancel: () => void;
  onSave: (form: Record<string, string>) => void;
  busy: boolean;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const draft: Record<string, string> = {};
    for (const col of cols) draft[col.key] = toInput(col, initial?.[col.key]);
    return draft;
  });

  return (
    <tr className="editing">
      {cols.map((col) => (
        <td key={col.key}>
          {col.readOnly ? (
            <span className="muted mono">{initial ? display(col, initial[col.key]) : 'avto'}</span>
          ) : col.kind === 'bool' ? (
            <select value={form[col.key] || 'false'} onChange={(e) => setForm({ ...form, [col.key]: e.target.value })}>
              <option value="false">yo’q</option>
              <option value="true">ha</option>
            </select>
          ) : (
            <input
              value={form[col.key] ?? ''}
              placeholder={col.kind === 'money' ? "so'm" : col.kind === 'period' ? 'YYYY-MM' : col.kind === 'date' ? 'YYYY-MM-DD' : ''}
              onChange={(e) => setForm({ ...form, [col.key]: e.target.value })}
            />
          )}
        </td>
      ))}
      <td className="num nowrap">
        <Btn kind="primary" disabled={busy} onClick={() => onSave(form)}>Saqlash</Btn>{' '}
        <Btn disabled={busy} onClick={onCancel}>Bekor</Btn>
      </td>
    </tr>
  );
}

function ResourceTable({ resource, onChanged }: { resource: Resource; onChanged: () => void }) {
  const [data, setData] = useState<ListResponse<Record_> | null>(null);
  const [skip, setSkip] = useState(0);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(PAGE), skip: String(skip) });
    if (q && resource.searchable) params.set('q', q);
    try {
      setData(await api.get<ListResponse<Record_>>(`${resource.path}?${params}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [resource.path, resource.searchable, skip, q]);

  useEffect(() => {
    setSkip(0);
    setEditing(null);
    setCreating(false);
    setNotice(null);
  }, [resource.key]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(message);
      setEditing(null);
      setCreating(false);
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
      title={resource.title}
      subtitle={resource.note}
      actions={
        <Btn kind="primary" onClick={() => { setCreating(true); setEditing(null); }}>
          + Yangi
        </Btn>
      }
    >
      {resource.searchable && (
        <div className="toolbar inset">
          <input placeholder="ism bo’yicha qidirish…" value={q} onChange={(e) => { setQ(e.target.value); setSkip(0); }} />
          <span className="muted">{total} ta yozuv</span>
        </div>
      )}

      {error && <Msg kind="error">Xato: {error}</Msg>}
      {notice && <Msg kind="ok">{notice}</Msg>}

      <table className="list">
        <thead>
          <tr>
            {resource.cols.map((col) => (
              <th key={col.key} className={col.kind === 'money' ? 'num' : undefined}>{col.label}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {creating && (
            <Editor
              cols={resource.cols}
              busy={busy}
              onCancel={() => setCreating(false)}
              onSave={(form) =>
                void run(
                  () => api.post(resource.path, buildPayload(resource.cols, form)),
                  'Yangi yozuv qo’shildi.',
                )
              }
            />
          )}
          {data?.items.map((item) => {
            const id = String(item._id);
            if (editing === id) {
              return (
                <Editor
                  key={id}
                  cols={resource.cols}
                  initial={item}
                  busy={busy}
                  onCancel={() => setEditing(null)}
                  onSave={(form) =>
                    void run(
                      () => api.patch(`${resource.path}/${id}`, buildPayload(resource.cols, form, item)),
                      'Yozuv yangilandi.',
                    )
                  }
                />
              );
            }
            return (
              <tr key={id}>
                {resource.cols.map((col) => (
                  <td key={col.key} className={col.kind === 'money' ? 'num' : col.key === '_id' ? 'mono' : undefined}>
                    {display(col, item[col.key])}
                  </td>
                ))}
                <td className="num nowrap">
                  <Btn onClick={() => { setEditing(id); setCreating(false); }}>Tahrirlash</Btn>{' '}
                  <Btn
                    kind="danger"
                    disabled={busy}
                    onClick={() => void run(() => api.del(`${resource.path}/${id}`), `${id} o’chirildi.`)}
                  >
                    O’chirish
                  </Btn>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {data && data.items.length === 0 && !creating && <Empty>Yozuv yo’q.</Empty>}

      {total > PAGE && (
        <div className="toolbar inset">
          <Btn disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - PAGE))}>← oldingi</Btn>
          <span className="muted">{skip + 1}–{Math.min(skip + PAGE, total)} / {total}</span>
          <Btn disabled={skip + PAGE >= total} onClick={() => setSkip(skip + PAGE)}>keyingi →</Btn>
        </div>
      )}
    </Card>
  );
}

export function Reference({ onChanged }: { onChanged: () => void }) {
  const [active, setActive] = useState(RESOURCES[0]);
  return (
    <>
      <div className="subnav">
        {RESOURCES.map((resource) => (
          <button
            key={resource.key}
            className={active.key === resource.key ? 'active' : ''}
            onClick={() => setActive(resource)}
          >
            {resource.title}
          </button>
        ))}
      </div>
      <ResourceTable resource={active} onChanged={onChanged} />
    </>
  );
}
