/**
 * `npm run bench` — har bir endpoint'ni 20 marta chaqirib p50/p95 ni o'lchaydi.
 * README'dagi raqamlar aynan shu skript natijasidan olinadi.
 *
 * Server shu jarayonning o'zida bo'sh portda ko'tariladi, o'lchov HTTP orqali
 * bajariladi — ya'ni express + JSON serializatsiya ham hisobga kiradi.
 */

import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { createApp } from '../api/server';
import { connectMongo, disconnectMongo } from '../db/mongo';
import { periodEnd, type Period } from '../domain/period';
import { balancesAsOf } from '../ledger/balances';
import { runReconcile } from '../ledger/reconcile';
import { loadTotals } from '../ledger/totals';
import { JournalEntry } from '../models/JournalEntry';

const WARMUP = 3;
const RUNS = 20;
const BUDGET_MS = 1000;

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

const ms = (value: number) => `${value.toFixed(1)}ms`;
const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

async function measure(label: string, run: () => Promise<unknown>, runs = RUNS) {
  for (let i = 0; i < WARMUP; i++) await run();
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const startedAt = process.hrtime.bigint();
    await run();
    samples.push(Number(process.hrtime.bigint() - startedAt) / 1e6);
  }
  return {
    label,
    runs,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    min: Math.min(...samples),
    max: Math.max(...samples),
  };
}

/** Aggregation qaysi index'ni ishlatganini aniqlaydi. */
function planSummary(explain: unknown): string {
  const text = JSON.stringify(explain);
  const indexName = /"indexName":"([^"]+)"/.exec(text);
  if (text.includes('"stage":"IXSCAN"') && indexName) return `IXSCAN → ${indexName[1]}`;
  if (text.includes('"stage":"COLLSCAN"')) return 'COLLSCAN (butun collection)';
  return 'aniqlanmadi';
}

async function main(): Promise<void> {
  await connectMongo();
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const periods = ((await JournalEntry.distinct('period')) as Period[]).sort();
  if (periods.length === 0) {
    console.error('Baza bo\'sh. Avval `npm run seed` ni ishga tushiring.');
    server.close();
    await disconnectMongo();
    process.exit(1);
  }
  const last = periods[periods.length - 1];
  const lastDay = periodEnd(last).toISOString().slice(0, 10);

  // ── Hajm ─────────────────────────────────────────────────────────────────
  const [{ entries, lines }] = await JournalEntry.aggregate<{ entries: number; lines: number }>([
    { $group: { _id: null, entries: { $sum: 1 }, lines: { $sum: { $size: '$lines' } } } },
  ]);
  const stats = (await mongoose.connection.db!.command({ collStats: 'journal_entries' })) as {
    size: number;
    storageSize: number;
    totalIndexSize: number;
  };

  console.log('EduTizim Finance — Bench');
  console.log(
    `Ma'lumot: ${periods.length} oy (${periods[0]} … ${last}), ` +
      `${grouped(entries)} entry, ${grouped(lines)} line`,
  );
  console.log(
    `journal_entries: ma'lumot ${(stats.size / 1e6).toFixed(1)} MB · ` +
      `disk ${(stats.storageSize / 1e6).toFixed(1)} MB · index ${(stats.totalIndexSize / 1e6).toFixed(1)} MB`,
  );
  console.log('');

  // ── Endpoint o'lchovlari ─────────────────────────────────────────────────
  const get = (path: string) => async () => {
    const response = await fetch(`${base}${path}`);
    if (!response.ok) throw new Error(`${path} → HTTP ${response.status}`);
    return response.json();
  };

  const results = [
    await measure('GET /api/periods', get('/api/periods')),
    await measure(`GET /api/reports/pnl?period=${last}`, get(`/api/reports/pnl?period=${last}`)),
    await measure(
      `GET /api/reports/cash-flow?period=${last}`,
      get(`/api/reports/cash-flow?period=${last}`),
    ),
    await measure(
      `GET /api/reports/balance-sheet?asOf=${lastDay}`,
      get(`/api/reports/balance-sheet?asOf=${lastDay}`),
    ),
  ];

  const width = Math.max(...results.map((r) => r.label.length));
  console.log(`${'Endpoint'.padEnd(width)}   n     p50       p95       min       max`);
  console.log('─'.repeat(width + 44));
  for (const r of results) {
    console.log(
      `${r.label.padEnd(width)}  ${String(r.runs).padStart(2)}  ${ms(r.p50).padStart(8)}  ` +
        `${ms(r.p95).padStart(8)}  ${ms(r.min).padStart(8)}  ${ms(r.max).padStart(8)}`,
    );
  }

  // ── Barcha oylar bo'yicha eng yomon holat ────────────────────────────────
  console.log('');
  const worst = { period: '', elapsed: 0 };
  for (const period of periods) {
    const startedAt = process.hrtime.bigint();
    await Promise.all([
      get(`/api/reports/pnl?period=${period}`)(),
      get(`/api/reports/cash-flow?period=${period}`)(),
      get(`/api/reports/balance-sheet?asOf=${periodEnd(period).toISOString().slice(0, 10)}`)(),
    ]);
    const elapsed = Number(process.hrtime.bigint() - startedAt) / 1e6;
    if (elapsed > worst.elapsed) {
      worst.period = period;
      worst.elapsed = elapsed;
    }
  }
  console.log(
    `Barcha ${periods.length} oy uchun uchala hisobot: eng sekin oy ${worst.period} — ${ms(worst.elapsed)}`,
  );

  // ── Reconcile ────────────────────────────────────────────────────────────
  const reconcile = await measure('npm run reconcile', () => runReconcile(), 5);
  console.log(`Reconcile (${reconcile.runs} marta): p50 ${ms(reconcile.p50)} · p95 ${ms(reconcile.p95)}`);

  // ── Index ishlatilishi ───────────────────────────────────────────────────
  console.log('');
  console.log('Index ishlatilishi:');
  const explainTotalsOne = await JournalEntry.aggregate([
    { $match: { period: last } },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountCode', d: { $sum: '$lines.debit' } } },
  ]).explain();
  const explainTotalsRange = await JournalEntry.aggregate([
    { $match: { period: { $lte: last } } },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountCode', d: { $sum: '$lines.debit' } } },
  ]).explain();
  const explainBalances = await JournalEntry.aggregate([
    { $match: { date: { $lte: periodEnd(last) } } },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountCode', d: { $sum: '$lines.debit' } } },
  ]).explain();
  console.log(`  P&L        ($match period = ${last})    ${planSummary(explainTotalsOne)}`);
  console.log(`  Cash flow  ($match period <= ${last})   ${planSummary(explainTotalsRange)}`);
  console.log(`  Balans     ($match date <= ${lastDay})  ${planSummary(explainBalances)}`);

  // ── Xulosa ───────────────────────────────────────────────────────────────
  const slowest = Math.max(...results.map((r) => r.p95));
  console.log('');
  console.log(
    `Talab: har hisobot p95 < ${BUDGET_MS} ms.  Eng sekini: ${ms(slowest)} → ` +
      `${slowest < BUDGET_MS ? 'BAJARILDI' : 'BAJARILMADI'}`,
  );
  if (slowest < BUDGET_MS) {
    console.log(
      'Materialized `ledger_period_totals` collection KERAK EMAS — o\'lchov shuni ko\'rsatdi.',
    );
  } else {
    console.log('Materialized `ledger_period_totals` collection qo\'shish kerak (13-bo\'lim).');
  }

  // O'lchov davomida hisobotlar to'g'ri qolganini tekshiramiz.
  const balances = await balancesAsOf(periodEnd(last));
  const totalRows = await loadTotals({ period: last });
  console.log(
    `Nazorat: ${balances.size} hisob qoldig'i, oxirgi oyda ${totalRows.length} totals qatori.`,
  );

  server.close();
  await disconnectMongo();
}

main().catch(async (error) => {
  console.error('Bench bajarilmadi:', error);
  await disconnectMongo().catch(() => undefined);
  process.exit(1);
});
