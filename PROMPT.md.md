# Claude Code Build Prompt — EduTizim.uz Moliya moduli

> Bu faylni to'liq holicha Claude Code'ga bering (yoki repo root'ga `PROMPT.md` deb qo'ying va
> `claude "PROMPT.md ni o'qi va Faza 0 dan boshla"` deb ishga tushiring).

---

## 0. Rol va vazifa

Sen senior Node.js/TypeScript backend engineer'san. Bo'sh papkadan boshlab, o'quv markaz CRM
tizimining **moliya modulini** quryapsan. Modul uchta hisobot chiqaradi: **Foyda va zarar (P&L)**,
**Pul oqimi (Cash Flow)**, **Balans (Balance Sheet)**.

Baholash mezoni bitta: **raqamlar aniq to'g'ri bo'lishi va har bir qatorni izohlab bera olish.**
Chiroyli kod, ko'p abstraksiya, dizayn — baholanmaydi. Aniqlik baholanadi.

**Stack (majburiy, muzokara yo'q):** Node.js 20+ · TypeScript · MongoDB (Mongoose 8) · React + TS (kichik qism)

---

## 1. Buzilmaydigan qoidalar

1. **Double-entry ledger** — yagona haqiqat manbai. Uchala hisobot ham **faqat** journal'dan
   hisoblanadi. Hech qanday hisobot alohida jadvalda "saqlanmaydi".
2. **Pul — butun son, tiyinda.** `1 UZS = 100 tiyin`. `float`/`double` **taqiqlanadi**.
   Har bir summa uchun `Number.isSafeInteger()` tekshiruvi bo'lsin.
3. **Balансlashtiruvchi "plug" qator taqiqlanadi.** Agar farq chiqsa — modelni tuzat, farqni
   yopma. Bu avtomatik rad etish sababi.
4. **Har bir provodka balanslashgan bo'lishi shart:** `Σ debit === Σ credit`. Aks holda yozilmaydi
   (post qilishda exception).
5. **Timezone bug'i bo'lmasin.** `date` — har doim UTC yarim tunda saqlanadi (`new Date(Date.UTC(y, m-1, d))`).
   `period` — `'YYYY-MM'` string, UTC sanadan hisoblanadi va **document'ga yoziladi**. Hech qayerda
   local timezone konversiyasi ishlatilmaydi.
6. **Sodda kod.** Repository pattern yo'q, generic CRUD service yo'q, DI container yo'q,
   AutoMapper-simon mapper yo'q. Har bir funksiya nima qilayotgani bir qarashda ko'rinsin.
   Buxgalteriya mantig'i murakkab bo'lgan joyda **o'zbekcha komment** yoz.
7. **Commit tarixi ko'rinib tursin** — har faza oxirida mazmunli commit (15-bo'limga qara).

---

## 2. Loyiha strukturasi

```
edutizim-finance/
├── docker-compose.yml            # faqat mongo
├── .env.example                  # MONGO_URL, PORT
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── README.md
├── DECISIONS.md
├── ai-log.md
├── src/
│   ├── domain/
│   │   ├── money.ts              # tiyin helper'lari
│   │   ├── accounts.ts           # chart of accounts (konstanta)
│   │   └── types.ts
│   ├── db/
│   │   ├── mongo.ts              # connect/disconnect
│   │   └── indexes.ts
│   ├── models/
│   │   ├── JournalEntry.ts       # ASOSIY model
│   │   ├── Student.ts
│   │   ├── Enrollment.ts
│   │   ├── Employee.ts
│   │   ├── Investor.ts
│   │   └── Loan.ts
│   ├── ledger/
│   │   ├── post.ts               # postEntry() — validatsiya + yozish
│   │   ├── events.ts             # biznes hodisa → provodka (6-bo'lim)
│   │   ├── totals.ts             # bitta aggregation pass → period×account totals
│   │   ├── balances.ts           # balanceAsOf()
│   │   └── close.ts              # oy oxiri closing entry
│   ├── reports/
│   │   ├── pnl.ts
│   │   ├── cashFlow.ts
│   │   └── balanceSheet.ts
│   ├── api/
│   │   ├── server.ts             # express
│   │   └── routes.ts
│   └── scripts/
│       ├── seed.ts
│       ├── reconcile.ts
│       └── bench.ts
├── tests/
│   ├── helpers/db.ts             # har test uchun alohida DB
│   ├── s1-prepayment.test.ts
│   ├── s2-salary.test.ts
│   ├── s3-investor.test.ts
│   ├── s4-loan.test.ts
│   ├── s5-equipment.test.ts
│   └── reconcile.test.ts
└── web/                          # Vite + React + TS, bitta sahifa
```

`package.json` scripts (majburiy):

```json
{
  "seed": "tsx src/scripts/seed.ts",
  "reconcile": "tsx src/scripts/reconcile.ts",
  "bench": "tsx src/scripts/bench.ts",
  "test": "vitest run",
  "dev": "concurrently -n api,web \"tsx watch src/api/server.ts\" \"npm --prefix web run dev\"",
  "dev:api": "tsx watch src/api/server.ts"
}
```

---

## 3. Asosiy arxitektura qarori — double-entry ledger

Uchta hisobot bir-biriga mos kelishining **yagona** ishonchli yo'li — ularni bitta manbadan
hosil qilish. Shuning uchun:

- Har bir biznes hodisa (to'lov, ish haqi, ijara, kredit, inkassatsiya...) → bitta
  **journal entry** → ikki yoki undan ortiq **line** (debit/credit).
- `Σ debit === Σ credit` har bir entry'da → **Aktivlar = Majburiyatlar + Kapital** avtomatik
  bajariladi (1-tenglik matematik kafolat, "umid" emas).
- Cash account'ga tegadigan har bir line **cash flow toifasi** bilan teglanadi → 2-tenglik
  ta'rif bo'yicha bajariladi, reconcile esa teglanmagan/xato teglangan holatlarni tutadi.
- Oy oxirida **closing entry** daromad va xarajat account'larini nolga tushirib, sof foydani
  Taqsimlanmagan foydaga (3900) ko'chiradi → 3-tenglik haqiqiy tekshiruvga aylanadi.

README'da shu tanlovni va rad etilgan alternativalarni yoz (14-bo'lim).

---

## 4. Hisoblar rejasi (chart of accounts)

`src/domain/accounts.ts` — konstanta, DB'da alohida collection **shart emas** (lekin xohlasang
`accounts` collection'ga seed qilib qo'ysang ham bo'ladi; haqiqat manbai — shu konstanta).

| Kod | Nomi | Type | Izoh |
|---|---|---|---|
| 1000 | Kassa | asset | **cash** |
| 1010 | Bank hisobi | asset | **cash** |
| 1500 | Asosiy vositalar | asset | jihoz, mebel |
| 2000 | Oldindan to'langan darslar | liability | deferred revenue |
| 2100 | To'lanmagan ish haqi | liability | accrued salaries |
| 2200 | Bank krediti | liability | loan principal |
| 3000 | Investor kapitali | equity | contributed capital |
| 3900 | Taqsimlanmagan foyda | equity | **faqat closing entry tegadi** |
| 4000 | O'quv daromadi | revenue | |
| 5000 | Ish haqi xarajati | expense | |
| 5100 | Ijara | expense | |
| 5200 | Kommunal | expense | |
| 5300 | Marketing | expense | |
| 5400 | Kredit foizi | expense | |

```ts
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export const CASH_ACCOUNTS = ['1000', '1010'] as const;
export const isCash = (code: string) => CASH_ACCOUNTS.includes(code as any);
// normalBalance: asset/expense → debit, liability/equity/revenue → credit
```

**3900 qoidasi:** bu account'ga faqat `entryType: 'closing'` entry'lar yozadi. Boshqa hech qayerdan
tegilmaydi. Shu qoida 3-tenglikni mazmunli qiladi.

---

## 5. Journal entry modeli

```ts
export type CashFlowCategory = 'operating' | 'investing' | 'financing' | 'transfer';
export type EntryType = 'business' | 'closing';

interface JournalLine {
  accountCode: string;
  debit: number;   // tiyin, >= 0, butun son
  credit: number;  // tiyin, >= 0, butun son
  cf?: CashFlowCategory;  // FAQAT cash account line'da
  cfLabel?: string;       // 'student_payments' | 'salaries' | 'rent' | ... (hisobot detali uchun)
  memo?: string;
}

interface JournalEntry {
  date: Date;            // UTC midnight
  period: string;        // 'YYYY-MM' — date'dan hosil qilinadi, indexlanadi
  entryType: EntryType;
  sourceType: string;    // 'student_payment' | 'revenue_recognition' | 'salary_accrual' | ...
  sourceId?: string;
  description: string;
  lines: JournalLine[];
}
```

### `postEntry()` validatsiyasi — buzilsa `throw`

1. `lines.length >= 2`
2. Har `line`da: `debit >= 0 && credit >= 0`, ikkalasi bir vaqtda `> 0` bo'lmaydi, ikkalasi
   bir vaqtda `0` ham bo'lmaydi, ikkalasi ham `Number.isSafeInteger`
3. `Σ debit === Σ credit` (**aniq tenglik**, epsilon yo'q)
4. `accountCode` chart of accounts'da mavjud
5. `isCash(accountCode) === true` → `cf` **bo'lishi shart**
6. `isCash(accountCode) === false` → `cf` **bo'lmasligi shart**
7. `entryType === 'closing'` → faqat revenue/expense/3900 account'lari ishlatiladi
8. `period` `date`dan hisoblanadi (parametrdan olinmaydi)

**Bir entry ichida bitta cash account bir necha marta kelishi mumkin** (kredit to'lovida bank
line'i `financing` va `operating` qismlarga bo'linadi — 6.9 ga qara).

### Index'lar (`src/db/indexes.ts`)

```
{ period: 1 }
{ date: 1 }
{ entryType: 1, period: 1 }
{ 'lines.accountCode': 1, date: 1 }
{ sourceType: 1, sourceId: 1 }
```

---

## 6. Hodisa → provodka jadvali

Bu bo'lim — talablarning kod ko'rinishi. `src/ledger/events.ts` da har biri alohida funksiya
bo'lsin (`recordStudentPayment`, `recognizeRevenue`, `accrueSalary`, ...).

**6.1. O'quvchi to'lovi (naqd yoki bank), N oyga**
```
Dr 1000/1010   summa      cf: operating, cfLabel: 'student_payments'
    Cr 2000    summa
```
Chegirma **net metodda**: to'lov va oldindan to'lov summasi allaqachon chegirmadan keyingi summa.
Kontra-daromad account'i ochilmaydi.

**6.2. Oy oxiri — daromadni tan olish (revenue recognition)**
```
Dr 2000   shu oy ulushi
    Cr 4000   shu oy ulushi
```
Har bir aktiv enrollment uchun, oyning oxirgi kunida.

**6.3. Oy oxiri — ish haqini hisoblash (accrual)**
```
Dr 5000   oylik summa
    Cr 2100   oylik summa
```
Pul harakati yo'q.

**6.4. Keyingi oy 5-sanasi — ish haqini to'lash**
```
Dr 2100   summa
    Cr 1010   summa      cf: operating, cfLabel: 'salaries'
```
P&L'ga ta'sir **yo'q**.

**6.5. Ijara / kommunal / marketing**
```
Dr 5100/5200/5300   summa
    Cr 1000/1010     summa    cf: operating, cfLabel: 'rent'|'utilities'|'marketing'
```

**6.6. Inkassatsiya (kassadan bankka)**
```
Dr 1010   summa      cf: transfer, cfLabel: 'collection'
    Cr 1000   summa   cf: transfer, cfLabel: 'collection'
```
Ikkala line ham cash → ikkalasi ham `cf` talab qiladi. `transfer` toifasi hisobotda
ko'rsatilmaydi va **netto nol** bo'lishi reconcile'da tekshiriladi.

**6.7. Investor kapitali**
```
Dr 1010   summa      cf: financing, cfLabel: 'capital_contribution'
    Cr 3000   summa
```
P&L'ga ta'sir **yo'q**.

**6.8. Kredit olish**
```
Dr 1010   summa      cf: financing, cfLabel: 'loan_received'
    Cr 2200   summa
```

**6.9. Kredit to'lovi (asosiy qarz + foiz) — bitta entry, cash line ikkiga bo'linadi**
```
Dr 2200   principal
Dr 5400   interest
    Cr 1010   principal    cf: financing, cfLabel: 'loan_principal'
    Cr 1010   interest     cf: operating,  cfLabel: 'loan_interest'
```

**6.10. Jihoz xaridi**
```
Dr 1500   summa
    Cr 1010   summa    cf: investing, cfLabel: 'equipment_purchase'
```
Amortizatsiya **hisoblanmaydi** (doiradan tashqarida).

**6.11. O'quvchi kursni tashladi — ishlatilmagan oldindan to'lov qaytariladi**
```
Dr 2000   qolgan summa
    Cr 1000/1010   qolgan summa    cf: operating, cfLabel: 'refund'
```
Alternativa (forfeiture → daromad tan olish) DECISIONS/README'da eslatib o'tiladi, lekin
implement qilinmaydi.

**6.12. Oy oxiri — closing entry (`entryType: 'closing'`, oyning eng oxirgi entry'si)**
```
Dr 4000   oyning jami daromadi
    Cr 5000/5100/5200/5300/5400   har biri oyning jami xarajati
    Cr 3900   sof foyda            (zarar bo'lsa Dr 3900)
```
Manba: shu oyning `entryType !== 'closing'` line'lari.

---

## 7. Hisobotlar

### 7.1. Umumiy hisoblash bazasi — `src/ledger/totals.ts`

Bitta aggregation pass, hamma joyda shu ishlatiladi:

```ts
// period × account × cf × isClosing kesimida debit/credit yig'indisi
db.journal_entries.aggregate([
  { $unwind: '$lines' },
  { $group: {
      _id: {
        period: '$period',
        account: '$lines.accountCode',
        cf: '$lines.cf',
        closing: { $eq: ['$entryType', 'closing'] }
      },
      debit:  { $sum: '$lines.debit' },
      credit: { $sum: '$lines.credit' }
  }}
])
```

`balanceAsOf(code, date)`: `$match { date: { $lte } }` + `$unwind` + `$group by accountCode`,
so'ng `normalBalance` bo'yicha ishora: asset/expense → `debit − credit`, boshqalari → `credit − debit`.
**Closing entry'lar ham kiritiladi.**

### 7.2. Foyda va zarar — `GET /api/reports/pnl?period=YYYY-MM`

Manba: shu `period`ning **`entryType !== 'closing'`** line'lari.

```json
{
  "period": "2026-01",
  "revenue": { "tuition": 60000000000, "total": 60000000000 },
  "expenses": {
    "salaries": 32000000000, "rent": 10000000000, "utilities": 0,
    "marketing": 5000000000, "loan_interest": 0, "total": 47000000000
  },
  "netProfit": 13000000000
}
```
(summalar tiyinda; API tiyin qaytaradi, formatlash frontend'da)

### 7.3. Pul oqimi — `GET /api/reports/cash-flow?period=YYYY-MM`

```
opening      = cashBalanceAsOf(oldingi oyning oxirgi kuni)
operating    = Σ (debit − credit)  cash line'lar,  cf='operating'
investing    = Σ (debit − credit)  cash line'lar,  cf='investing'
financing    = Σ (debit − credit)  cash line'lar,  cf='financing'
transfersNet = Σ (debit − credit)  cf='transfer'   → 0 bo'lishi SHART (assert)
netChange    = operating + investing + financing
closing      = opening + netChange
```
Har toifa ichida `cfLabel` bo'yicha breakdown ham qaytar (masalan `operating.inflows.student_payments`,
`operating.outflows.salaries`). `cashBalanceAsOf` = 1000 + 1010.

Qo'shimcha: `closing === cashBalanceAsOf(oyning oxirgi kuni)` — assert.

### 7.4. Balans — `GET /api/reports/balance-sheet?asOf=YYYY-MM-DD`

```
assets      = 1000 + 1010 + 1500
liabilities = 2000 + 2100 + 2200
equity      = 3000 + 3900 + currentPeriodEarnings
```
bu yerda:
```
currentPeriodEarnings = Σ(revenue accounts) − Σ(expense accounts),  balanceAsOf(D), closing'lar bilan
```
Yopilgan oy uchun bu **0** bo'ladi (closing revenue/expense'ni nolga tushirgan), oy o'rtasidagi
sanada esa hali yopilmagan foydani ko'rsatadi. Shu sabab tenglik **istalgan sanada** bajariladi.

Response'da `"check": assets.total − (liabilities.total + equity.total)` maydonini qaytar — 0 bo'lishi shart.

---

## 8. `npm run reconcile`

Bazadagi **hamma oy** bo'yicha uchala tenglikni tekshiradi. Hammasi **bitta aggregation pass**
(7.1) + in-memory hisob — N ta so'rov emas.

**Tekshiriladigan tengliklar:**

| # | Tenglik |
|---|---|
| 1 | `Aktivlar = Majburiyatlar + Kapital` (har oyning oxirgi kuniga) |
| 2 | `oy boshidagi pul + (operating + investing + financing) = oy oxiridagi pul` |
| 3 | `oyning sof foydasi = 3900 balansining shu oydagi o'zgarishi` |

**Qo'shimcha invariantlar (ular ham `exit 1` beradi):**
- Har bir entry'da `Σ debit === Σ credit`
- Har bir cash line'da `cf` mavjud; non-cash line'da `cf` yo'q
- `cf='transfer'` bo'yicha oylik netto = 0
- 3900'ga faqat `entryType='closing'` tegadi
- 2000 (oldindan to'lov) va 2100 (to'lanmagan ish haqi) hech qachon manfiy emas
- Har bir oy uchun aynan bitta closing entry mavjud

**Output formati:**

```
EduTizim Finance — Reconciliation
Davr: 2023-01 … 2025-12   (36 oy, 84 213 entry, 214 908 line)

[1] Balans tenglamasi (A = L + E)
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm
[2] Pul oqimi bog'lanishi
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm
[3] Foyda bog'lanishi (net profit = Δ retained earnings)
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm

Qo'shimcha invariantlar: 6/6 OK

NATIJA: TOZA        (1.24s)
```

Mos kelmagan oylar bo'lsa — har birini alohida qator qilib chiqar (oy, kutilgan, olingan, farq),
`exit 1`. Toza bo'lsa `exit 0`.

---

## 9. `npm run seed`

Deterministik: seeded PRNG (`mulberry32`), seed qiymati konsolga chiqadi va `--seed=N` bilan
o'zgartiriladi. Boshlashda barcha collection'lar tozalanadi.

**Hajm:** `2023-01-01` … `2025-12-31` (36 oy).

**Ma'lumot:**
- **520 o'quvchi.** Bazaviy oylik 600 000 so'm ±20%. ~15% chegirmali (10–30%). ~25% har 3 oyda
  oldindan to'laydi. ~8% ba'zi oylarda to'lamaydi → **o'sha oyda enrollment yo'q, daromad ham yo'q**
  (debitorlik qarzi modelga kiritilmaydi — README'da asosla). Oyiga ~2% chiqib ketadi, o'rniga
  yangilari qo'shiladi. Chiqib ketganda ishlatilmagan oldindan to'lov qaytariladi (6.11).
- **22 xodim.** Oylik 3–12 mln. Oy oxirida accrual, keyingi oyning 5-sanasida to'lov.
- **Har oy:** ijara 10 mln (5-sanada), kommunal 1.5–3 mln (10-sana), marketing 3–8 mln (15-sana).
- **2 investor:** #1 → 500 mln (2023-01-03), #2 → 200 mln (2023-01-03), #1 qo'shimcha 150 mln (2024-04).
- **1 kredit:** 2023-04-01 da 200 mln, yillik 18%. Har oy 20-sanada to'lov 12 mln:
  `interest = round(qoldiq × 0.18 / 12)`, `principal = 12 000 000 − interest`, oxirgi to'lovda
  qoldiqqa moslashtiriladi. **Butun tiyinda, qoldiq hech qachon manfiy bo'lmaydi.**
- **Jihoz:** 2023-01-05 da 240 mln, keyin 2024 va 2025 da 1–2 marta mebel/kompyuter.
- **To'lovlar:** ~40% naqd (1000), 60% bank (1010). Oy oxirida kassadagi pulning ~90% i bankka
  inkassatsiya qilinadi.

**Oy ichidagi tartib (qat'iy):**
1. 1–5: o'quvchi to'lovlari (6.1)
2. 5: o'tgan oy ish haqi to'lovi (6.4)
3. 5: ijara (6.5)
4. 10, 15: kommunal, marketing (6.5)
5. 20: kredit to'lovi (6.9)
6. oxirgi kun: inkassatsiya (6.6)
7. oxirgi kun: daromadni tan olish (6.2)
8. oxirgi kun: ish haqi accrual (6.3)
9. oxirgi kun: **closing entry (6.12) — oyning eng oxirgi yozuvi**

Bank qoldig'i hech qachon manfiy bo'lmasin (investor kapitali birinchi kunlarda kiradi).
Seed oxirida avtomatik `reconcile` chaqirilib, natija chiqarilsin.

---

## 10. Testlar (`npm test`)

Vitest. **Har test alohida, bo'sh bazadan.** `tests/helpers/db.ts`: har test fayli uchun
`edutizim_test_<random>` nomli DB yaratiladi, `afterAll` da `dropDatabase()`.

Har testda: hodisalarni yoz → kerakli oylarni yop (`closeMonth`) → hisobotlarni chaqir →
kutilgan qiymatlarni solishtir → **oxirida `runReconcile()` ni ham chaqirib toza ekanini tekshir.**

### 10.1. Oldindan to'lov
`2026-01-10`, 1 800 000 (yanvar/fevral/mart, oyiga 600 000)

| Tekshiruv | Kutilgan |
|---|---|
| Yanvar P&L: daromad | 600 000 |
| 31-yanvar balans: 2000 | 1 200 000 |
| Yanvar CF: operating kirim | 1 800 000 |
| 31-mart balans: 2000 | 0 |
| Yanvar–mart jami daromad | 1 800 000 |

### 10.2. Ish haqi
Oylik 8 000 000, yanvar uchun, to'lov `2026-02-05`

| Tekshiruv | Kutilgan |
|---|---|
| Yanvar P&L: ish haqi | 8 000 000 |
| 31-yanvar balans: 2100 | 8 000 000 |
| Yanvar CF: netChange | 0 |
| Fevral P&L: shu ish haqidan xarajat | 0 |
| Fevral CF: operating chiqim | 8 000 000 |
| 28-fevral balans: 2100 | 0 |

### 10.3. Investor kapitali
`2026-01-05`, 500 000 000

| Tekshiruv | Kutilgan |
|---|---|
| Yanvar P&L: daromad | 0 |
| Yanvar P&L: sof foyda | 0 |
| 31-yanvar balans: kapital (jami equity) | 500 000 000 |
| Yanvar CF: financing kirim | 500 000 000 |
| Yanvar CF: operating | 0 |

### 10.4. Kredit
`2026-02-01`: 200 000 000 olindi. `2026-02-20`: jami 12 000 000 (foiz 3 000 000, asosiy 9 000 000).
Foiz summasi **berilgan** — 18% dan qayta hisoblanmaydi (oy oxiri accrued interest doiradan tashqarida).

| Tekshiruv | Kutilgan |
|---|---|
| Fevral P&L: kreditdan xarajat | 3 000 000 |
| 28-fevral balans: 2200 | 191 000 000 |
| Fevral CF: financing (netto) | +191 000 000 |
| Fevral CF: operating chiqim | 3 000 000 |

### 10.5. Jihoz
`2026-01-08`, 240 000 000

| Tekshiruv | Kutilgan |
|---|---|
| Yanvar P&L: xarajat | 0 |
| 31-yanvar balans: 1500 | 240 000 000 |
| Yanvar CF: investing chiqim | 240 000 000 |

### 10.6. `reconcile.test.ts`
Kichik seed (3 oy) generatsiya qilib, uchala tenglikni assert qiladi + ataylab
noto'g'ri entry (`Σdebit ≠ Σcredit`) yozishga urinish `throw` berishini tekshiradi.

---

## 11. API

Express, JSON, CORS ochiq. Auth **yo'q** (doiradan tashqarida).

```
GET /api/reports/pnl?period=2026-01
GET /api/reports/cash-flow?period=2026-01
GET /api/reports/balance-sheet?asOf=2026-01-31
GET /api/periods                    # mavjud oylar ro'yxati (frontend selector uchun)
GET /health
```

Har javobda `meta: { elapsedMs }` bo'lsin.

---

## 12. Frontend (maksimum 30 daqiqa)

`web/` — Vite + React + TS. Bitta sahifa:
- `<select>` — `/api/periods` dan oylar
- Uchta `<table>`: P&L, Cash Flow, Balance Sheet (balans `asOf` = tanlangan oyning oxirgi kuni)
- Balans ostida: `Aktivlar − (Majburiyatlar + Kapital) = 0 ✓` qatori
- Summalar `so'm` da formatlanadi (tiyin / 100, `Intl.NumberFormat('uz-UZ')`)

UI kutubxona yo'q, CSS minimal. Vite proxy: `/api` → `http://localhost:3000`.

---

## 13. Unumdorlik

Talab: 3 yillik ma'lumotda **har bir hisobot < 1 soniya**.

Qilinadigan ishlar:
1. 5-bo'limdagi index'lar
2. Har hisobot — **bitta** aggregation pipeline (loop ichida query yo'q)
3. `reconcile` — hamma oy uchun **bitta** pass (7.1), so'ng in-memory hisob
4. `npm run bench` — har bir endpoint'ni 20 marta chaqirib `p50/p95` ni chiqaradi va
   entry/line sonini yozadi. README uchun aynan shu raqamlar ishlatiladi.

Agar `bench` 1 soniyadan oshsa: `ledger_period_totals` materialized collection qo'sh
(`{period, accountCode, cf, closing, debit, credit}`), seed oxirida to'ldiriladi,
`reconcile` uni **to'g'ridan-to'g'ri hisob bilan solishtiradi** (divergensiyani tutish uchun).
Oshmasa — qo'shma, README'da "kerak bo'lmadi, o'lchov shuni ko'rsatdi" deb yoz.

---

## 14. Hujjatlar

### README.md
- O'rnatish: `docker compose up -d` → `npm i` → `npm run seed` → `npm run reconcile` → `npm test` → `npm run dev`
- **"Ma'lumotlar modeli va nima uchun"** (bu bo'lim baholashda alohida o'rin tutadi):
  - Nima uchun double-entry ledger
  - Rad etilgan variantlar va sabablari:
    1. *Uchta alohida jadval (pnl/cashflow/balance)* — bir manbadan hosil bo'lmagani uchun
       vaqt o'tib divergensiya muqarrar, tenglik faqat qo'lda "moslashtirish" bilan chiqadi
    2. *Faqat tranzaksiyalar jurnali (single-entry, kirim/chiqim)* — pul oqimini beradi,
       lekin accrual (oldindan to'lov, hisoblangan ish haqi) ni ifodalay olmaydi → foyda noto'g'ri
    3. *Har oy uchun snapshot saqlash* — retroaktiv tuzatishda hamma snapshot qayta hisoblanishi kerak
  - `deferred revenue` (2000) va `accrued salaries` (2100) — foyda bilan pul o'rtasidagi ko'prik
  - Closing entry nima uchun kerak: 3-tenglikni **haqiqiy** tekshiruvga aylantirish uchun
  - Nima uchun tiyin (butun son)
  - Qabul qilingan soddalashtirishlar: debitorlik qarzi yo'q (to'lamagan o'quvchi = o'sha oy
    xizmat olmadi), amortizatsiya yo'q, oy oxiri accrued interest yo'q, chegirma net metodda
- **O'lchovlar:** entry/line soni, DB hajmi, har endpoint p50/p95, reconcile vaqti
- Optimallashtirish: nima qildim va nega

### DECISIONS.md (maksimum 1 sahifa) — 11-bo'lim, investor ulushi

Talab: *"Har oyda foydadan menga tegishli ulushni hisoblab, hisobotda ko'rsatinglar."*

**Kimga qanday savol beraman (aniq, umumiy emas):**

*Investorga / ta'sischiga:*
1. "Ulush" — bu (a) faqat hisobotdagi informatsion qator, (b) har oy e'lon qilinadigan va
   to'lanishi shart bo'lgan majburiyat, yoki (c) haqiqiy pul to'lovi? Uchtasi uch xil provodka.
2. Foizni nima belgilaydi: shartnomadagi qat'iy foizmi yoki kiritilgan kapitalga pro-rata?
   Agar pro-rata bo'lsa — oy oxiridagi kapital qoldig'i bo'yichami yoki kunlar bo'yicha
   o'rtacha og'irliklanganmi?
3. Baza qaysi ko'rsatkich: P&L'dagi sof foydami, yoki kredit foizi/soliqdan oldingi foydami?
4. Zarar chiqqan oyda nima bo'ladi — ulush 0 mi, yoki manfiy bo'lib keyingi oy foydasidan
   qoplanadimi (loss carryforward)?
5. Qaysi oydan boshlab kuchga kiradi — birinchi kapital kiritilgan oydanmi yoki shartnoma
   sanasidanmi? Retroaktiv qayta hisob kerakmi?
6. 2024-04 dagi qo'shimcha kapital kiritilgandan keyin foiz qayta hisoblanadimi?

*Ta'sischiga / direktorga:*
7. Barcha investorlarning jami ulushi necha foiz — cap table qayerda va uni kim tasdiqlaydi?
   Imzolangan hujjat bormi?
8. Ulushni "hisobotda ko'rsatish" — kim ko'radi? Har investor faqat o'zinikinimi yoki hammasini?
9. Priority/preferred return, hurdle rate bormi?

**Javob kutmasdan qabul qiladigan qarorlarim:**
- **v1 da bu faqat informatsion hisobot qatori, provodka yozilmaydi.** Sabab: tasdiqlanmagan
  da'vo majburiyat emas; uni 2xxx account'ga yozish kapitalni sun'iy kamaytiradi va
  tasdiqlanmagan raqam balansga kirib qoladi. Direktor tasdiqlaganda alohida hodisa
  (`dividend_declared`) sifatida qo'shiladi.
- Baza: P&L'dagi **sof foyda** (mavjud hisobot bilan bir xil manba, farq bo'lmasligi uchun).
- Taqsimlash: kiritilgan kapitalga pro-rata, **oy oxiridagi qoldiq** bo'yicha (kunlar bo'yicha
  og'irliklash — v2).
- Zarar oyi: ulush manfiy hisoblanadi va **kümulyativ** yuritiladi; hisobotda ham oylik,
  ham kümulyativ raqam ko'rsatiladi. Sabab: aks holda foyda-zarar navbatlashganda investor
  haqiqiy natijadan ko'proq oladi.

**Ma'lumotlar modeliga ta'siri:**
- Yangi `investors` collection: `{ name, sharePercent?, startDate }`
- Kapital provodkalariga `sourceId = investorId` qo'shiladi (allaqachon bor) → 3000 account'i
  investor kesimida hisoblanadi
- Yangi endpoint `GET /api/reports/profit-allocation?period=` — **hisoblanadi, saqlanmaydi**
- Uchta mavjud hisobot va uchta tenglik **umuman o'zgarmaydi** (provodka yozilmagani uchun)
- Agar keyinchalik (b)/(c) variantiga o'tilsa: yangi `2300 To'lanadigan dividend` (liability)
  va `3910 E'lon qilingan dividend` (equity contra) account'lari kerak bo'ladi va balans
  tenglamasi shular orqali saqlanadi

**Birinchi versiyaga kiritmayman:** haqiqiy dividend to'lovi oqimi, dividend soliqlari,
preferred return / hurdle rate, ulush transferi, kunlar bo'yicha og'irliklangan kapital,
investorga alohida ko'rish huquqi (auth doiradan tashqarida).

### ai-log.md
Ishlatilgan vositalar (Claude Code, model nomi) + eng foydali 3–5 prompt **to'liq matni** +
har biriga bir qator: nima uchun foydali bo'ldi. Prompt'lar haqiqiy bo'lsin.

---

## 15. Fazalar va commit'lar

Har faza oxirida commit. Bitta katta commit — rad etish sababi.

| # | Faza | Commit |
|---|---|---|
| 0 | Repo skeleti, tsconfig, docker-compose, mongo connect | `chore: project scaffold + mongo` |
| 1 | `money.ts`, `accounts.ts`, `types.ts` | `feat: chart of accounts and tiyin money model` |
| 2 | `JournalEntry` model + `postEntry()` validatsiya + index'lar | `feat: double-entry journal with validation` |
| 3 | `events.ts` — 6-bo'limdagi barcha hodisalar | `feat: business event to journal mapping` |
| 4 | `totals.ts`, `balances.ts`, `close.ts` | `feat: aggregation core and month-end closing` |
| 5 | `pnl.ts`, `cashFlow.ts`, `balanceSheet.ts` | `feat: three financial reports` |
| 6 | 5 ta stsenariy testi | `test: five required scenarios` |
| 7 | `reconcile.ts` | `feat: reconcile command with three equalities` |
| 8 | `seed.ts` (3 yil) | `feat: 3-year realistic seed` |
| 9 | Express API | `feat: report endpoints` |
| 10 | React sahifa | `feat: minimal report UI` |
| 11 | `bench.ts` + index tuning | `perf: single-pass aggregation and indexes` |
| 12 | README, DECISIONS, ai-log | `docs: model rationale, decisions, ai log` |

---

## 16. Tugadi deyish sharti (Definition of Done)

- [ ] `npm run seed` — 36 oy, 520+ o'quvchi, 22 xodim, 2 investor, 1 kredit, xatosiz
- [ ] `npm run reconcile` — **toza**, `exit 0`, uchala tenglikda farq **aniq 0**
- [ ] `npm test` — 5 ta stsenariy + reconkile testi yashil
- [ ] `npm run bench` — har hisobot p95 < 1000 ms, raqamlar README'da
- [ ] `npm run dev` — API + sahifa ishlaydi, oy tanlanadi, uchala jadval ko'rinadi
- [ ] README'da model tanlovi va rad etilgan variantlar yozilgan
- [ ] DECISIONS.md va ai-log.md to'ldirilgan
- [ ] 12+ mazmunli commit
- [ ] Hech qanday "balansni moslashtiruvchi" qator yo'q
- [ ] Kodda `float` arifmetikasi yo'q, hamma summa tiyinda butun son

---

## 17. Qilmaydigan ishlar

Autentifikatsiya va rollar · amortizatsiya · soliqlar · valyuta konvertatsiyasi ·
multi-tenant · deploy/CI · UI dizayni · Excel/PDF eksport · debitorlik qarzi ·
oy oxiri accrued interest · repository/service abstraksiya qatlamlari.

---

## 18. Ishlash tartibi

Faza 0 dan boshla. Har faza oxirida: `npm test` ni ishga tushir, natijani ko'rsat, commit qil,
keyingi fazaga o't. Faza 7 dan keyin **har bir** o'zgarishdan so'ng `npm run reconcile` ni
qayta ishga tushir — toza bo'lmasa keyingi fazaga o'tma.

Noaniq joy chiqsa: eng sodda va buxgalteriya jihatidan to'g'ri variantni tanla, tanlovni
README'ning "Qabul qilingan soddalashtirishlar" bo'limiga yoz va davom et.
