/**
 * API testi — CRUD va biznes hodisalari HTTP orqali.
 *
 * Asosiy savol: foydalanuvchi API orqali ishlaganda ledger buzilishi mumkinmi?
 * Shuning uchun har blokdan keyin reconcile chaqiriladi va toza ekani tekshiriladi.
 *
 * Server shu jarayonning o'zida bo'sh portda ko'tariladi (bench.ts kabi), ya'ni
 * express, JSON parsing va xato kodlari ham test doirasiga kiradi.
 */

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server';
import { A } from '../src/domain/accounts';
import { soms } from '../src/domain/money';
import { utcDate } from '../src/domain/period';
import { closeMonth } from '../src/ledger/close';
import { accrueSalary, payOverhead } from '../src/ledger/events';
import { postEntry } from '../src/ledger/post';
import { runReconcile } from '../src/ledger/reconcile';
import { JournalEntry } from '../src/models/JournalEntry';
import { setupTestDb, teardownTestDb } from './helpers/db';
import { expectReconcileClean } from './helpers/reconcile';

let server: Server;
let base: string;

async function call(
  method: string,
  path: string,
  payload?: unknown,
): Promise<{ status: number; body: any }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const get = (path: string) => call('GET', path);
const post = (path: string, payload?: unknown) => call('POST', path, payload ?? {});
const patch = (path: string, payload: unknown) => call('PATCH', path, payload);
const del = (path: string) => call('DELETE', path);

beforeAll(async () => {
  await setupTestDb('api');
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await teardownTestDb();
});

describe('Ma\'lumotnoma CRUD', () => {
  let studentId = '';

  it('CREATE — monthlyFee SERVERDA hisoblanadi (net metod)', async () => {
    const { status, body } = await post('/api/students', {
      name: 'Test O\'quvchi',
      baseFee: soms(1_000_000),
      discountPercent: 20,
      paysQuarterly: true,
      joinedPeriod: '2026-01',
    });
    expect(status).toBe(200);
    expect(body.student.monthlyFee).toBe(soms(800_000)); // 1 000 000 × 80%
    studentId = body.student._id;
  });

  it('READ — bitta va ro\'yxat', async () => {
    const one = await get(`/api/students/${studentId}`);
    expect(one.status).toBe(200);
    expect(one.body.student.name).toBe('Test O\'quvchi');

    const list = await get('/api/students?limit=10');
    expect(list.body.total).toBe(1);
  });

  it('UPDATE — chegirma o\'zgarsa monthlyFee qayta hisoblanadi', async () => {
    const { body } = await patch(`/api/students/${studentId}`, { discountPercent: 50 });
    expect(body.student.monthlyFee).toBe(soms(500_000));
  });

  it('CREATE — noto\'g\'ri ma\'lumot 400 beradi', async () => {
    expect((await post('/api/students', { name: 'X' })).status).toBe(400);
    expect((await post('/api/students', { name: 'X', baseFee: 1000.5, joinedPeriod: '2026-01' })).status).toBe(400);
    expect((await post('/api/students', { name: 'X', baseFee: 1000, joinedPeriod: '2026-13' })).status).toBe(400);
  });

  it('DELETE — bog\'liq provodka yo\'q bo\'lsa o\'chadi', async () => {
    const { body } = await post('/api/employees', {
      name: 'Vaqtinchalik Xodim',
      role: 'Metodist',
      monthlySalary: soms(4_000_000),
    });
    expect((await del(`/api/employees/${body.employee._id}`)).status).toBe(200);
    expect((await get(`/api/employees/${body.employee._id}`)).status).toBe(404);
  });

  it('DELETE — bog\'liq provodka bo\'lsa 409', async () => {
    await post('/api/events/student-payment', {
      date: '2026-01-10',
      amount: soms(500_000),
      cashAccount: A.BANK,
      studentId,
    });
    const { status, body } = await del(`/api/students/${studentId}`);
    expect(status).toBe(409);
    expect(body.error).toContain('provodka bor');
  });

  it('Investor va kredit CRUD', async () => {
    const investor = await post('/api/investors', { name: 'Test Investor', startDate: '2026-01-01' });
    expect(investor.status).toBe(200);
    expect((await patch(`/api/investors/${investor.body.investor._id}`, { sharePercent: 40 })).body.investor.sharePercent).toBe(40);

    const loan = await post('/api/loans', {
      bank: 'Test Bank',
      principal: soms(100_000_000),
      annualRatePercent: 18,
      startDate: '2026-01-01',
      monthlyPayment: soms(6_000_000),
      paymentDay: 20,
    });
    expect(loan.status).toBe(200);
    expect((await get('/api/loans')).body.total).toBe(1);
  });

  it('ma\'lumotnoma o\'zgarishi ledger\'ga TEGMAYDI', expectReconcileClean);
});

describe('Biznes hodisalari — 11 ta endpoint', () => {
  const D = '2026-02-10';

  it('hammasi balanslashgan provodka yozadi', async () => {
    const cases: [string, Record<string, unknown>][] = [
      ['student-payment', { amount: soms(1_800_000), cashAccount: A.KASSA, months: 3 }],
      ['revenue-recognition', { amount: soms(600_000) }],
      ['salary-accrual', { amount: soms(8_000_000) }],
      ['salary-payment', { amount: soms(8_000_000) }],
      ['overhead', { amount: soms(10_000_000), kind: 'rent' }],
      ['cash-collection', { amount: soms(1_000_000) }],
      ['capital-contribution', { amount: soms(50_000_000) }],
      ['loan-received', { amount: soms(100_000_000) }],
      ['loan-payment', { principal: soms(9_000_000), interest: soms(1_500_000) }],
      ['equipment-purchase', { amount: soms(20_000_000) }],
      ['prepayment-refund', { amount: soms(600_000) }],
    ];

    for (const [path, payload] of cases) {
      const { status, body } = await post(`/api/events/${path}`, { date: D, ...payload });
      expect(status, `${path}: ${body?.error}`).toBe(200);
      const debit = body.entry.lines.reduce((a: number, l: any) => a + l.debit, 0);
      const credit = body.entry.lines.reduce((a: number, l: any) => a + l.credit, 0);
      expect(debit, `${path} balanslashmagan`).toBe(credit);
      expect(body.entry.period).toBe('2026-02');
    }
  });

  it('kredit to\'lovi cash line\'ni ikkiga bo\'ladi (financing + operating)', async () => {
    const { body } = await get('/api/journal?period=2026-02&sourceType=loan_payment');
    const lines = body.items[0].lines;
    expect(lines).toHaveLength(4);
    expect(lines.filter((l: any) => l.cf === 'financing')).toHaveLength(1);
    expect(lines.filter((l: any) => l.cf === 'operating')).toHaveLength(1);
  });

  it('noto\'g\'ri summa 400 beradi', async () => {
    expect((await post('/api/events/student-payment', { date: D, amount: 0, cashAccount: A.BANK })).status).toBe(400);
    expect((await post('/api/events/student-payment', { date: D, amount: 1.5, cashAccount: A.BANK })).status).toBe(400);
    expect((await post('/api/events/student-payment', { date: D, amount: -100, cashAccount: A.BANK })).status).toBe(400);
    expect((await post('/api/events/overhead', { date: D, amount: 100, kind: 'noma\'lum' })).status).toBe(400);
    expect((await post('/api/events/student-payment', { date: '10.02.2026', amount: 100, cashAccount: A.BANK })).status).toBe(400);
  });
});

describe('Jurnal — append-only', () => {
  it('PATCH va DELETE endpointlari umuman yo\'q', async () => {
    const { body } = await get('/api/journal?limit=1');
    const id = body.items[0]._id;
    expect((await patch(`/api/journal/${id}`, { description: 'o\'zgartirish' })).status).toBe(404);
    expect((await del(`/api/journal/${id}`)).status).toBe(404);
  });

  it('STORNO teskari provodka yozadi, asl provodka joyida qoladi', async () => {
    const before = await JournalEntry.countDocuments();
    const { body: list } = await get('/api/journal?period=2026-02&sourceType=equipment_purchase');
    const original = list.items[0];

    const { status, body } = await post(`/api/journal/${original._id}/reverse`);
    expect(status).toBe(200);
    expect(body.reversal.description).toContain('STORNO');
    expect(body.reversal.reversalOf).toBe(original._id);

    // Asl provodka o'chirilmagan — jurnalda ikkalasi ham bor
    expect(await JournalEntry.countDocuments()).toBe(before + 1);
    expect((await get(`/api/journal/${original._id}`)).status).toBe(200);

    // Debet va kredit joyi almashgan, cf teg saqlangan
    const reversedLines = body.reversal.lines;
    expect(reversedLines.find((l: any) => l.accountCode === A.ASOSIY_VOSITALAR).credit).toBe(soms(20_000_000));
    expect(reversedLines.find((l: any) => l.accountCode === A.BANK).debit).toBe(soms(20_000_000));
    expect(reversedLines.find((l: any) => l.accountCode === A.BANK).cf).toBe('investing');
  });

  it('ikkinchi marta storno qilinmaydi (409)', async () => {
    const { body: list } = await get('/api/journal?period=2026-02&sourceType=equipment_purchase');
    const original = list.items.find((i: any) => !i.reversalOf);
    expect(original.reversed).toBe(true);
    const { status, body } = await post(`/api/journal/${original._id}/reverse`);
    expect(status).toBe(409);
    expect(body.error).toContain('allaqachon storno');
  });

  it('mavjud bo\'lmagan provodka 404', async () => {
    expect((await post('/api/journal/64b7f0000000000000000000/reverse')).status).toBe(404);
    expect((await get('/api/journal/notanid')).status).toBe(404);
  });
});

describe('Yopilgan davr qulfi', () => {
  it('oy yopilgandan keyin unga provodka yozilmaydi (409)', async () => {
    expect((await post('/api/periods/2026-02/close')).status).toBe(200);

    const { status, body } = await post('/api/events/overhead', {
      date: '2026-02-15',
      amount: soms(1_000_000),
      kind: 'utilities',
    });
    expect(status).toBe(409);
    expect(body.error).toContain('yopilgan');
  });

  it('yopilgan oydagi provodkani storno qilib bo\'lmaydi (409)', async () => {
    const { body: list } = await get('/api/journal?period=2026-02&sourceType=overhead_payment');
    const target = list.items.find((i: any) => !i.reversed && !i.reversalOf);
    expect((await post(`/api/journal/${target._id}/reverse`)).status).toBe(409);
  });

  it('closing entry storno qilinmaydi — qayta ochish kerak', async () => {
    const { body: list } = await get('/api/journal?period=2026-02&entryType=closing');
    expect(list.items).toHaveLength(1);
    const { status, body } = await post(`/api/journal/${list.items[0]._id}/reverse`);
    expect(status).toBe(409);
    expect(body.error).toContain('qayta ochish');
  });

  it('ikkinchi marta yopilmaydi (409)', async () => {
    expect((await post('/api/periods/2026-02/close')).status).toBe(409);
  });

  it('yopilgandan keyin ledger toza', expectReconcileClean);

  it('qayta ochish → tuzatish → qayta yopish', async () => {
    const reopen = await del('/api/periods/2026-02/close');
    expect(reopen.status).toBe(200);
    expect(reopen.body.deletedClosingEntries).toBe(1);

    // Endi yozish mumkin
    const added = await post('/api/events/overhead', {
      date: '2026-02-15',
      amount: soms(1_000_000),
      kind: 'utilities',
    });
    expect(added.status).toBe(200);

    // Ochiq oyda 3-tenglik buzilgan bo'lishi KERAK — reconcile buni tutadi
    const dirty = await runReconcile();
    expect(dirty.clean).toBe(false);
    expect(dirty.equalities[2].mismatches.map((m) => m.period)).toContain('2026-02');

    // Qayta yopgach — toza
    expect((await post('/api/periods/2026-02/close')).status).toBe(200);
    const clean = await runReconcile();
    expect(clean.clean).toBe(true);
  });

  it('yopilmagan oyni qayta ochib bo\'lmaydi (404)', async () => {
    expect((await del('/api/periods/2026-05/close')).status).toBe(404);
  });
});

describe('Hisobot endpointlari CRUD\'dan keyin ham to\'g\'ri', () => {
  it('/api/periods yopilgan-yopilmaganini ko\'rsatadi', async () => {
    const { body } = await get('/api/periods');
    const feb = body.periods.find((p: any) => p.period === '2026-02');
    expect(feb.closed).toBe(true);
    expect(feb.lastDay).toBe('2026-02-28');
  });

  it('balans tenglamasi hamma oyda 0', async () => {
    const { body } = await get('/api/periods');
    for (const period of body.periods) {
      const bs = await get(`/api/reports/balance-sheet?asOf=${period.lastDay}`);
      expect(bs.body.check, `${period.period} balansi`).toBe(0);
    }
  });

  it('/api/reconcile UI uchun matn ham qaytaradi', async () => {
    const { body } = await get('/api/reconcile');
    expect(body.clean).toBe(true);
    expect(body.text).toContain('NATIJA: TOZA');
    expect(body.invariants).toHaveLength(6);
  });

  it('reconcile — yakuniy holat toza', expectReconcileClean);
});

describe('Qo\'lda yozilgan provodka bilan aralash ishlash', () => {
  it('kod orqali yozilgan va API orqali yozilgan provodkalar bir xil qoidaga bo\'ysunadi', async () => {
    // Kod orqali: 2026-04 ga ish haqi accrual va ijara
    await postEntry(accrueSalary({ date: utcDate(2026, 4, 30), amount: soms(5_000_000) }));
    await postEntry(payOverhead({ date: utcDate(2026, 4, 5), amount: soms(3_000_000), kind: 'rent' }));

    // API orqali: o'sha oyga yana bitta
    expect(
      (await post('/api/events/overhead', { date: '2026-04-10', amount: soms(500_000), kind: 'utilities' })).status,
    ).toBe(200);

    await closeMonth('2026-04');

    const pnl = await get('/api/reports/pnl?period=2026-04');
    expect(pnl.body.expenses.salaries).toBe(soms(5_000_000));
    expect(pnl.body.expenses.rent).toBe(soms(3_000_000));
    expect(pnl.body.expenses.utilities).toBe(soms(500_000));
    expect(pnl.body.netProfit).toBe(-soms(8_500_000));

    await expectReconcileClean();
  });
});
