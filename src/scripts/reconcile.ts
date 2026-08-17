/**
 * `npm run reconcile` — bazadagi hamma oy bo'yicha uchala tenglikni tekshiradi.
 * Toza bo'lsa exit 0, farq topilsa exit 1.
 */

import { connectMongo, disconnectMongo, mongoUrl } from '../db/mongo';
import { formatReconcileReport, runReconcile } from '../ledger/reconcile';

async function main(): Promise<void> {
  await connectMongo();
  try {
    const report = await runReconcile();
    console.log(formatReconcileReport(report));
    process.exitCode = report.clean ? 0 : 1;
  } finally {
    await disconnectMongo();
  }
}

main().catch((error) => {
  console.error(`Reconcile bajarilmadi (${mongoUrl()}):`, error);
  process.exit(1);
});
