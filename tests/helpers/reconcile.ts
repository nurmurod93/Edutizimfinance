import { expect } from 'vitest';
import { formatReconcileReport, runReconcile } from '../../src/ledger/reconcile';

/**
 * Har stsenariy testining oxirida chaqiriladi: ledger toza bo'lmasa,
 * xato xabarida to'liq reconcile hisoboti ko'rinadi.
 */
export async function expectReconcileClean(): Promise<void> {
  const report = await runReconcile();
  expect(report.clean, `\n${formatReconcileReport(report)}\n`).toBe(true);
}
