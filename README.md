# EduTizim.uz — Moliya moduli

O'quv markaz CRM tizimining moliya moduli. Uchta hisobot chiqaradi — **Foyda va zarar (P&L)**,
**Pul oqimi (Cash Flow)**, **Balans (Balance Sheet)** — va uchalasi ham **bitta double-entry
journal'dan** hisoblanadi.

**Stack:** Node.js 22 · TypeScript · MongoDB 7 (Mongoose 8) · Express · React + Vite · Vitest

---

## 1. Ishga tushirish

```bash
docker compose up -d          # faqat mongo (port 27017)
npm install
cp .env.example .env          # MONGO_URL, PORT

npm run seed                  # 36 oylik ma'lumot (~7s), oxirida reconcile avtomatik ishlaydi
npm run reconcile             # uchala tenglikni tekshiradi → exit 0/1
npm test                      # 57 ta test
npm run bench                 # p50/p95 o'lchovi
npm run dev                   # API :3000 + sahifa :5173
```

`npm run seed -- --seed=123` — boshqa PRNG seed bilan boshqa (lekin baribir deterministik) baza.

---

## 2. Ma'lumotlar modeli va nima uchun

### 2.1. Yagona haqiqat manbai — double-entry journal

Butun tizimda **bitta** yoziladigan collection bor: `journal_entries`. Har bir biznes hodisa
(to'lov, ish haqi, ijara, kredit, inkassatsiya) bitta **provodkaga** aylanadi, provodka esa
ikki yoki undan ortiq **line**'dan iborat:

```ts
{ date, period, entryType, sourceType, sourceId, description,
  lines: [{ accountCode, debit, credit, cf?, cfLabel?, memo? }] }
```

Uchala hisobot ham shu collection'dan **hisoblanadi**. Hech qanday hisobot alohida jadvalda
saqlanmaydi, hech qayerda "oxirgi holat" keshlanmaydi.

**Nima uchun aynan shunday.** Uchta hisobot bir-biriga mos kelishining ishonchli yo'li bitta:
ularni bitta manbadan hosil qilish. Bu tanlov uchala tenglikni *umidga* emas, *matematikaga*
aylantiradi:

| Tenglik | Nima uchun avtomatik bajariladi |
|---|---|
| Aktivlar = Majburiyatlar + Kapital | Har provodkada `Σdebit === Σcredit`. Bundan `(aktiv + xarajat) = (majburiyat + kapital + daromad)`, ya'ni `aktiv = majburiyat + kapital + (daromad − xarajat)` kelib chiqadi. |
| Oy boshidagi pul + (op + inv + fin) = oy oxiridagi pul | Cash hisobga (1000/1010) tegadigan **har** line majburiy `cf` teg bilan yoziladi (`postEntry` buni tekshiradi), shuning uchun pul harakati ta'rifi bo'yicha to'rt toifaga to'liq bo'linadi. |
| Oyning sof foydasi = 3900 balansining o'zgarishi | Oy oxiridagi closing entry daromad va xarajatni nolga tushirib, farqni 3900 ga ko'chiradi. 3900 ga **boshqa hech qayerdan tegilmaydi**. |

Uchinchi qoida — eng muhim tafsilot. Agar biznes provodkalari ham 3900 ga yozsa, "sof foyda =
Δ3900" tekshiruvi hech narsani isbotlamas, o'zidan-o'zi chiqib ketaverardi. `postEntry` esa
`entryType: 'closing'` bo'lmagan provodkani 3900 ga qo'ymaydi, reconcile ham buni alohida
invariant sifatida tekshiradi. Shu sabab uchinchi tenglik **haqiqiy** tekshiruv.

### 2.2. Rad etilgan variantlar

**1) Uchta alohida jadval: `pnl`, `cashflow`, `balance`.**
Bu eng tez yozilarkan ko'ringan variant. Rad etildi, chunki uchta jadval uchta mustaqil
haqiqat manbai bo'lib qoladi. Yanvar oyining bitta provodkasi mart oyida tuzatilsa, uchala
jadval ham qo'lda qayta hisoblanishi kerak — kimdir bittasini unutadi va tizim jimgina
noto'g'ri raqam ko'rsatib turadi. Bunday modelda tenglik faqat qo'lda "moslashtirish" (plug)
bilan chiqadi, ya'ni aynan taqiqlangan narsa bilan.

**2) Faqat tranzaksiyalar jurnali (single-entry: kirim/chiqim).**
Bu variant pul oqimini yaxshi beradi, lekin **accrual**ni umuman ifodalay olmaydi.
1 800 000 so'mlik uch oylik oldindan to'lov yanvar kirimida turadi — demak yanvar foydasi
1 800 000 bo'lib chiqadi, aslida 600 000 bo'lishi kerak. Xuddi shunday, yanvarda hisoblangan
lekin fevralda to'lanadigan ish haqi yanvar foydasidan tushib qoladi. Ya'ni bu model
**foydani tizimli ravishda noto'g'ri ko'rsatadi**, faqat pulni to'g'ri ko'rsatadi.
Bizga esa ikkalasi ham kerak.

**3) Har oy uchun snapshot saqlash.**
O'qish tez bo'lardi, lekin retroaktiv tuzatish (o'tgan oyning provodkasi noto'g'ri
kiritilganda) undan keyingi **hamma** snapshotni qayta hisoblashni talab qiladi. Bir marta
o'tkazib yuborilsa — snapshotlar va journal orasida jimgina divergensiya paydo bo'ladi.
Bundan tashqari o'lchov ko'rsatdiki (7-bo'lim), hisobotlar to'g'ridan-to'g'ri hisoblanganda
ham 1 soniyalik byudjetdan 8 barobar past — ya'ni snapshot uchun hech qanday sabab yo'q.

### 2.3. `2000` va `2100` — foyda bilan pul o'rtasidagi ko'prik

Foyda va pul bir narsa emas. Farqni aynan ikkita majburiyat hisobi ushlab turadi:

- **2000 — Oldindan to'langan darslar (deferred revenue).** Pul kelgan, xizmat hali ko'rsatilmagan.
  To'lov paytida `Dr 1000/1010 → Cr 2000`; har oy oxirida shu oy ulushi `Dr 2000 → Cr 4000`.
  Pul yanvarda keladi, daromad esa uch oyga bo'linadi.
- **2100 — To'lanmagan ish haqi (accrued salaries).** Xizmat olingan, pul hali chiqmagan.
  Oy oxirida `Dr 5000 → Cr 2100` (pul qimirlamaydi), keyingi oyning 5-sanasida
  `Dr 2100 → Cr 1010` (foyda qimirlamaydi).

Shu ikki hisob bo'lmasa, P&L va Cash Flow bir xil raqamni ko'rsatib qolardi — va ikkalasi ham
noto'g'ri bo'lardi.

### 2.4. Nima uchun tiyin (butun son)

Hamma summa **tiyinda**, `number` tipida, lekin **har doim butun son**. `1 so'm = 100 tiyin`.

`float`/`double` arifmetikasi taqiqlangan, chunki `0.1 + 0.2 !== 0.3`. Buxgalteriyada bu xato
har provodkada to'planadi va oxirida balans tenglamasi `0` emas, `0.00000001` bo'lib chiqadi.
Biz esa **aniq tenglikni** tekshiramiz — epsilon yo'q. Shuning uchun:

- `assertTiyin()` har summani `Number.isSafeInteger()` bilan tekshiradi (`postEntry` da ham,
  Mongoose sxemasida ham);
- `allocate(total, parts)` summani yo'qotishsiz bo'ladi — `Σ bo'laklar === total`, aniq;
- foiz `mulDiv(qoldiq, 18, 1200)` bilan hisoblanadi: ko'paytma butun sonda bajariladi,
  faqat bo'lish natijasi yaxlitlanadi.

BSON'da qiymatlar `double` sifatida yotadi, lekin `double` butun sonlarni `2^53` gacha **aniq**
saqlaydi. Bizdagi eng katta yig'indi ~`5·10^12` tiyin — chegaradan uch tartib past, shuning uchun
`$sum` ham aniq ishlaydi. Bu 8-bo'limdagi tekshiruv bilan tasdiqlangan (bazada bitta ham
kasrli summa yo'q).

### 2.5. Timezone

`date` **har doim UTC yarim tunda** saqlanadi, `period` (`'YYYY-MM'`) **shu UTC sanadan**
hosil qilinadi va hujjatga yoziladi. Barcha sana amallari bitta faylda — `src/domain/period.ts`,
va u faqat `Date.UTC` / `getUTC*` ishlatadi.

`postEntry()` sanaga qat'iy: UTC yarim tun bo'lmasa **xato beradi** (normalizatsiya qilmaydi).
Sabab: Toshkent UTC+5, `new Date(2026, 0, 31)` lokal yarim tun UTC bo'yicha 30-yanvarga tushadi
va 31-yanvardagi closing entry `balanceAsOf('2026-01-31')` ga ba'zan tushib, ba'zan tushmay
qolardi. Frontend ham oyning oxirgi kunini o'zi hisoblamaydi — uni `/api/periods` serverdan
tayyor beradi.

### 2.6. Qabul qilingan soddalashtirishlar

| Soddalashtirish | Sabab |
|---|---|
| **Debitorlik qarzi yo'q.** To'lamagan o'quvchi = o'sha oyda enrollment yo'q, daromad ham yo'q. | Modelga `1200 Debitorlik` qo'shish har oyda "kim qancha qarz" degan ikkinchi haqiqat manbaini keltirib chiqaradi va uni undirish/hisobdan chiqarish siyosati kerak bo'ladi. O'quv markazda odatiy holat: to'lamagan o'quvchi darsga kirmaydi — ya'ni xizmat ko'rsatilmagan, demak daromad ham yo'q. Bu buxgalteriya jihatidan to'g'ri va sodda. |
| **Amortizatsiya hisoblanmaydi.** | Doiradan tashqarida (17-bo'lim). Jihoz 1500 da to'liq qiymatida turadi. |
| **Oy oxiri accrued interest yo'q.** | Kredit foizi to'lov kunida (20-sana) tan olinadi. Doiradan tashqarida (17-bo'lim). |
| **Chegirma net metodda.** | Kontra-daromad hisobi ochilmaydi: 2000 va 4000 ga chegirmadan keyingi summa tushadi. Yalpi/net daromadni ajratib ko'rsatish talabi yo'q edi. |
| **Kursni tashlaganda — refund, forfeiture emas.** | Ishlatilmagan oldindan to'lov qaytariladi (`Dr 2000 → Cr 1010`). Muqobil variant — qaytarmay, qolgan summani daromad deb tan olish (`Dr 2000 → Cr 4000`) — shartnoma shartiga bog'liq, shuning uchun implement qilinmadi. |
| **Soliqlar, valyuta, auth, multi-tenant yo'q.** | 17-bo'lim. |

---

## 3. Hisoblar rejasi

Haqiqat manbai — `src/domain/accounts.ts` dagi konstanta (DB'da alohida collection yo'q:
hisoblar ro'yxati kodning bir qismi, migratsiya talab qilmaydi va `postEntry` validatsiyasi
uni to'g'ridan-to'g'ri ishlatadi).

| Kod | Nomi | Type | Izoh |
|---|---|---|---|
| 1000 | Kassa | asset | **cash** |
| 1010 | Bank hisobi | asset | **cash** |
| 1500 | Asosiy vositalar | asset | |
| 2000 | Oldindan to'langan darslar | liability | deferred revenue |
| 2100 | To'lanmagan ish haqi | liability | accrued salaries |
| 2200 | Bank krediti | liability | |
| 3000 | Investor kapitali | equity | |
| 3900 | Taqsimlanmagan foyda | equity | **faqat closing entry tegadi** |
| 4000 | O'quv daromadi | revenue | |
| 5000 / 5100 / 5200 / 5300 / 5400 | Ish haqi / Ijara / Kommunal / Marketing / Kredit foizi | expense | |

Normal qoldiq: `asset`, `expense` → debet; `liability`, `equity`, `revenue` → kredit.

---

## 4. `postEntry()` — nima yozilmaydi

Provodka quyidagilardan bittasini buzsa, **yozilmaydi** (`LedgerError`):

1. `lines.length >= 2`
2. `debit >= 0`, `credit >= 0`, ikkalasi ham butun son; bir line'da ikkalasi bir vaqtda `> 0` emas va bir vaqtda `0` ham emas
3. `Σdebit === Σcredit` — **aniq** tenglik, epsilon yo'q
4. `accountCode` hisoblar rejasida mavjud
5. cash hisob (1000/1010) → `cf` va `cfLabel` **majburiy**
6. cash bo'lmagan hisob → `cf`/`cfLabel` **taqiqlangan**
7. `entryType: 'closing'` → faqat daromad/xarajat/3900
8. `date` UTC yarim tunda; `period` undan hisoblanadi (parametrdan **olinmaydi**)

Hech qayerda balanslashtiruvchi "plug" qator yo'q. Closing entry'dagi 3900 qatori ham plug emas:
u `daromad − xarajat` ta'rifi bo'yicha hisoblanadi va u yozilgach `Σdebit === Σcredit`
matematik ravishda bajariladi.

---

## 5. `npm run reconcile`

Bazadagi **hamma oy** bo'yicha uchala tenglikni va oltita invariantni tekshiradi.

```
EduTizim Finance — Reconciliation
Davr: 2023-01 … 2025-12   (36 oy, 36 108 entry, 72 420 line)

[1] Balans tenglamasi (A = L + E)
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm
[2] Pul oqimi bog'lanishi
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm
[3] Foyda bog'lanishi (net profit = Δ retained earnings)
    Tekshirildi: 36 oy   Mos kelmadi: 0   Jami farq: 0 so'm

Qo'shimcha invariantlar: 6/6 OK

NATIJA: TOZA        (0.19s)
```

Invariantlar: (1) har provodkada `Σdebit === Σcredit`; (2) cash line'da `cf` bor, cash
bo'lmaganida yo'q; (3) `cf='transfer'` oylik nettosi 0; (4) 3900 ga faqat closing tegadi;
(5) 2000 va 2100 hech bir **kunda** manfiy emas; (6) har oyda aynan bitta closing entry.

Farq topilsa — har bir mos kelmagan oy alohida qator bo'lib chiqadi (oy, kutilgan, olingan,
farq) va `exit 1`. Hech narsa "moslashtirilmaydi".

**Reconcile'ning o'zi ishlayaptimi?** Doim "TOZA" deydigan tekshiruv hech narsani isbotlamaydi,
shuning uchun `tests/reconcile.test.ts` da validatsiyani **chetlab o'tib** (to'g'ridan-to'g'ri
driver orqali) uch xil buzilish kiritiladi va reconcile ularning har birini topishi assert
qilinadi: balanslashmagan yozuv, teglanmagan cash line, o'chirilgan closing entry.

---

## 6. Testlar

`npm test` — 6 fayl, **57 ta test**. Har test fayli o'ziga alohida baza yaratadi
(`edutizim_test_<label>_<random>`), `afterAll` da `dropDatabase()`.

| Fayl | Nima tekshiradi |
|---|---|
| `s1-prepayment.test.ts` | Oldindan to'lov: pul yanvarda 1 800 000, daromad esa oyiga 600 000 |
| `s2-salary.test.ts` | Ish haqi: xarajat yanvarda, pul chiqimi fevralda |
| `s3-investor.test.ts` | Kapital kiritish daromad emas — P&L 0, CF financing |
| `s4-loan.test.ts` | Kredit to'lovi bitta provodka, cash line financing/operating ga bo'linadi |
| `s5-equipment.test.ts` | Jihoz xarajat emas — aktivning shakl o'zgarishi |
| `reconcile.test.ts` | 3 oylik mini seed, uchala tenglik, buzuq provodka rad etilishi, reconcile'ning o'zi ishlashi |

Har stsenariy testi oxirida `runReconcile()` chaqiriladi va toza ekani tekshiriladi.

---

## 7. O'lchovlar

`npm run bench` natijasi (36 oy, 36 108 entry / 72 420 line; Windows 11, Docker Desktop,
MongoDB 7.0.40):

| Endpoint | p50 | p95 | min | max |
|---|---:|---:|---:|---:|
| `GET /api/periods` | 2.6 ms | 5.4 ms | 2.0 ms | 6.2 ms |
| `GET /api/reports/pnl?period=2025-12` | 5.4 ms | 6.8 ms | 5.0 ms | 7.1 ms |
| `GET /api/reports/cash-flow?period=2025-12` | 115.5 ms | 121.6 ms | 106.5 ms | 130.7 ms |
| `GET /api/reports/balance-sheet?asOf=2025-12-31` | 84.7 ms | 90.9 ms | 78.5 ms | 90.9 ms |

- Barcha 36 oy uchun uchala hisobot: eng sekin oy **2025-12 → 116.9 ms**
- `reconcile`: p50 **187.7 ms**, p95 201.4 ms
- `seed`: **6.9 s**
- Baza hajmi: `journal_entries` — ma'lumot 12.0 MB, diskda 1.7 MB (siqilgan), indexlar 2.4 MB
- Boshqa collection'lar: 888 o'quvchi, 18 535 enrollment, 22 xodim, 2 investor, 1 kredit

**Talab p95 < 1000 ms — 8 barobar zaxira bilan bajarildi.**

### Optimallashtirish: nima qildim va nega

1. **Har hisobot — bitta aggregation pipeline.** Loop ichida so'rov yo'q. Pul oqimi hisobotida
   `opening` va `closing` uchun alohida `balanceAsOf` chaqirilmaydi: `loadTotals({ to: period })`
   shu oygacha bo'lgan barcha oylarni bitta pass'da beradi, `opening` esa undan oldingi oylar
   yig'indisi sifatida **xotirada** hisoblanadi.
2. **5 ta index** (`src/db/indexes.ts`). `explain` bilan tekshirildi — uchala asosiy so'rov ham
   `IXSCAN`: P&L → `period_1`, cash flow → `period_1` (range), balans → `date_1`.
3. **`reconcile` — 3 ta so'rov, oylar soniga bog'liq emas.** 36 oy uchun ham, 360 oy uchun ham
   uchta: (a) `loadTotals()` — 7.1 dagi yagona pass; (b) bitta `$facet` — provodka/line
   darajasidagi struktura tekshiruvlari, har sub-pipeline faqat **buzilgan** yozuvni qaytaradi;
   (c) 2000/2100 uchun kunlik harakat. Qolgan hamma hisob prefiks yig'indi bilan xotirada.
4. **Materialized `ledger_period_totals` collection QO'SHILMADI.** 13-bo'limdagi shart —
   "agar bench 1 soniyadan oshsa" — bajarilmadi: eng sekin hisobot 121.6 ms. Keshni saqlash esa
   yangi divergensiya manbai bo'lardi, ya'ni loyihaning asosiy g'oyasiga zid. **Kerak bo'lmadi,
   o'lchov shuni ko'rsatdi.**

---

## 8. API

```
GET /health
GET /api/periods                                  → [{ period, lastDay }]
GET /api/reports/pnl?period=2025-12
GET /api/reports/cash-flow?period=2025-12
GET /api/reports/balance-sheet?asOf=2025-12-31
GET /api/reports/profit-allocation?period=2025-12  (qo'shimcha, DECISIONS.md ga qarang)
```

Har javobda `meta: { elapsedMs }`. Summalar **tiyinda** qaytadi — formatlash frontendda.
Noto'g'ri parametr → `400`, hisobot assert'i buzilsa → `500` (noto'g'ri raqam qaytarishdan
ko'ra baland ovozda yiqilish afzal). Auth yo'q, CORS ochiq (doiradan tashqarida).

---

## 9. Loyiha strukturasi

```
src/
  domain/     money.ts · accounts.ts · period.ts · types.ts
  db/         mongo.ts · indexes.ts
  models/     JournalEntry.ts (asosiy) · Student · Enrollment · Employee · Investor · Loan
  ledger/     post.ts · events.ts · totals.ts · balances.ts · close.ts · reconcile.ts
  reports/    pnl.ts · cashFlow.ts · balanceSheet.ts · profitAllocation.ts
  api/        server.ts · routes.ts
  scripts/    seed.ts · reconcile.ts · bench.ts
tests/        helpers/ · s1…s5 · reconcile.test.ts
web/          Vite + React + TS, bitta sahifa
```

Repository pattern, generic CRUD service, DI container, mapper qatlami — yo'q.
`ledger/events.ts` funksiyalari **sof**: provodkani quradi, DB'ga tegmaydi. Yozish
`postEntry()` / `postEntries()` orqali — validatsiya bitta joyda qoladi va seed minglab
provodkani bitta `insertMany` bilan yozadi.

### Texnik topshiriqdan farqlar (ataylab qilingan)

- **`src/domain/period.ts` qo'shildi.** 2-bo'limdagi ro'yxatda yo'q edi, lekin timezone qoidasi
  (5-qoida) butun loyiha bo'ylab tarqalib ketmasligi uchun barcha sana amallari bitta faylga
  yig'ildi.
- **`loadTotals` kalitiga `cfLabel` qo'shildi.** 7.1 dagi kalitning ustki to'plami. Pul oqimi
  hisoboti `operating.inflows.student_payments` kabi detal talab qiladi; cfLabel'siz uni olish
  uchun ikkinchi so'rov kerak bo'lardi. Pass baribir bitta.
- **`reconcile` 1 emas, 3 ta aggregation ishlatadi.** Talabning mohiyati — "N ta so'rov emas"
  (oyiga bittadan emas). Uchtasi ham konstanta: oylar soni oshsa ham so'rovlar soni o'zgarmaydi.
- **`closeMonth()` daromad ham, xarajat ham bo'lmagan oyda `null` qaytaradi.** Nol summali
  provodka yozib bo'lmaydi (2-qoida). Shu sabab 6-invariant "har oyda **ko'pi bilan** bitta
  closing entry; P&L faoliyati bo'lgan oyda **aynan** bitta" deb aniqlashtirildi. Seed'dagi
  36 oyning hammasida faoliyat bor, ya'ni 36 ta closing entry.
- **`/api/reports/profit-allocation` qo'shildi.** 11-bo'limdagi majburiy ro'yxatdan tashqari.
  DECISIONS.md dagi qarorni hujjat emas, ishlaydigan kod qilib ko'rsatish uchun. **Provodka
  yozmaydi**, shuning uchun uchala tenglikka ta'sir qilishi mumkin emas.
- **Chiqib ketgan o'quvchiga qaytarish bankdan to'lanadi** va oyning oxirgi kunida, daromadni
  tan olishdan **keyin** yoziladi: o'quvchi shu oyda hali o'qigan, faqat keyingi oylar
  qaytariladi.

---

## 10. Seed haqida

Deterministik (`mulberry32`, seed konsolga chiqadi). 2023-01-01 … 2025-12-31:

- **520 aktiv o'quvchi** (36 oyda jami 888 — oyiga ~2% chiqib ketadi, o'rniga yangilari keladi).
  Bazaviy oylik 600 000 so'm ±20%; ~15% chegirmali (10–30%, net metod); ~25% har 3 oyda oldindan
  to'laydi; ~8% ba'zi oylarda to'lamaydi.
- **22 xodim**, oylik 3–12 mln. Oy oxirida accrual, keyingi oyning 5-sanasida to'lov.
- **Har oy:** ijara 10 mln (5-sana), kommunal 1.5–3 mln (10-sana), marketing 3–8 mln (15-sana).
- **2 investor:** 500 mln + 200 mln (2023-01-03), qo'shimcha 150 mln (2024-04).
- **1 kredit:** 2023-04-01 da 200 mln, yillik 18%, har oy 20-sanada 12 mln
  (`foiz = mulDiv(qoldiq, 18, 1200)`), oxirgi to'lov qoldiqqa moslashtiriladi.
- **To'lovlar:** ~40% naqd, 60% bank. Oy oxirida kassadagi pulning ~90% i bankka inkassatsiya.

Tekshirildi: kassa (1000) va bank (1010) qoldig'i **hech bir kunda manfiy emas**
(eng past: kassa 9 046 881,62 so'm 2024-01-31 da; bank 44 750 900 so'm 2023-01-01 da).
Bazada bitta ham kasrli summa yo'q.

---

## 11. Litsenziya / muallif

Test topshirig'i sifatida yozilgan. Qurilish jarayoni — `ai-log.md`,
investor ulushi bo'yicha qaror — `DECISIONS.md`.
