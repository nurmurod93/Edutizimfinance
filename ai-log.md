# ai-log.md

## 1. Ishlatilgan vositalar

| | |
|---|---|
| Vosita | **Claude Code** (CLI), Windows 11 + Git Bash / PowerShell |
| Model | **Claude Opus 5** (`claude-opus-5`), reasoning effort: `max` |
| Sana | 2026-08-17 … 2026-08-18 |
| Muhit | Node.js 22.21, MongoDB 7.0.40 (Docker Desktop), TypeScript 5.9, Vitest 3.2 |
| Natija | 13 ta commit, 36 108 provodka, 57 ta test, reconcile TOZA |

**Muhim izoh haqiqiylik haqida:** butun loyiha **bitta sessiyada, bitta ishga tushirish
prompti + repo'dagi spetsifikatsiya fayli** (`PROMPT.md.md`) asosida qurildi. Ya'ni bu yerda
"10 ta prompt bilan urinib ko'rdim" degan tarix yo'q — bo'lmagan narsani yozmayapman. Quyida
haqiqatan yuborilgan prompt va spetsifikatsiyaning natijaga eng ko'p ta'sir qilgan qismlari
keltirilgan.

---

## 2. Eng foydali promptlar

### 2.1. Ishga tushirish prompti (haqiqiy, to'liq matn)

```
PROMPT.md ni o'rganib chiq va loyiha qurishni boshla
```

**Nima uchun foydali bo'ldi:** qisqa, lekin spetsifikatsiyaga havola qilgani uchun kuchli.
"O'rganib chiq" (faqat o'qib chiqma) — avval butun hujjatni tahlil qilib, fazalar rejasini
tuzib, keyin kod yozishga o'tishga sabab bo'ldi. Agar "moliya moduli yozib ber" deyilganda,
model o'z tasavvuridagi arxitekturani tanlar edi — bu holda esa arxitektura (double-entry)
oldindan berilgan va bahs mavzusi emas edi.

### 2.2. Baholash mezonini bitta jumla bilan aniqlash (spetsifikatsiyadan)

```
Baholash mezoni bitta: raqamlar aniq to'g'ri bo'lishi va har bir qatorni izohlab bera olish.
Chiroyli kod, ko'p abstraksiya, dizayn — baholanmaydi. Aniqlik baholanadi.
```

**Nima uchun foydali bo'ldi:** bu jumla har bir ikkilanishda hal qiluvchi bo'ldi.
Masalan: "events.ts ni sof funksiyalar qilaymi yoki service klassmi?" — sof funksiya, chunki
uni testda ham, seed'da ham bir xil o'qish mumkin. "Xato bo'lganda 500 qaytaraymi yoki
raqamni baribir ko'rsataymi?" — 500, chunki noto'g'ri raqam eng yomon natija. Mezon aniq
bo'lmasa, model "chiroyli" tomonga og'ib ketadi.

### 2.3. Taqiqni ijobiy talab bilan birga berish (spetsifikatsiyadan)

```
Balanslashtiruvchi "plug" qator taqiqlanadi. Agar farq chiqsa — modelni tuzat,
farqni yopma. Bu avtomatik rad etish sababi.
```

**Nima uchun foydali bo'ldi:** LLM uchun eng katta vasvasa — "deyarli to'g'ri" natijani
1 tiyinlik tuzatish bilan yopish. Taqiq **va uning oqibati** birga aytilgani uchun bu variant
umuman ko'rib chiqilmadi. Buning o'rniga muammo ildizdan hal qilindi: `allocate()` summani
yo'qotishsiz bo'ladi, `mulDiv()` butun sonda ishlaydi, `postEntry()` esa epsilonsiz aniq
tenglikni talab qiladi. Natijada uchala tenglikda farq **aynan 0**.

### 2.4. Kutilgan qiymatlarni jadval bilan berish (spetsifikatsiyadan, 10-bo'lim)

```
| Yanvar P&L: daromad          | 600 000   |
| 31-yanvar balans: 2000       | 1 200 000 |
| Yanvar CF: operating kirim   | 1 800 000 |
```

**Nima uchun foydali bo'ldi:** bu — bajarilish mezonini kodga aylantirishning eng tez yo'li.
Testlarni yozishda "nima tekshirsam ekan" degan savol umuman tug'ilmadi; jadvalning har
qatori bitta `it()` ga aylandi. Bundan tashqari jadval **noto'g'ri modelni darhol tutadi**:
agar oldindan to'lov to'liq daromad deb yozilganda, birinchi qator 1 800 000 chiqib, test
qizarardi.

### 2.5. Fazalar va commit'larni oldindan belgilash (spetsifikatsiyadan, 15-bo'lim)

```
Har faza oxirida commit. Bitta katta commit — rad etish sababi.
Faza 7 dan keyin har bir o'zgarishdan so'ng npm run reconcile ni qayta ishga tushir —
toza bo'lmasa keyingi fazaga o'tma.
```

**Nima uchun foydali bo'ldi:** ishni 13 ta tekshirib bo'ladigan bosqichga bo'ldi. Har fazada
`tsc --noEmit` + `npm test` (+ 7-fazadan keyin `reconcile`) ishga tushirildi, shuning uchun
xato tarqalib ketmadi. Masalan 4-fazada `tsc` `PipelineStage` tipida xato topdi — u o'sha
yerda tuzatildi, 12-fazada emas.

---

## 3. Model qayerda foyda berdi, qayerda men qaror qabul qildim

**Model yaxshi bajargan ishlar**

- Spetsifikatsiyaning 6-bo'limidagi 11 ta provodka jadvalini kodga aylantirish — mexanik,
  lekin xatoga moyil ish (qaysi tomon debet, qaysi cf teg). Har biri komment bilan yozildi.
- Bir vaqtning o'zida 5 ta test faylini yozib, hammasini birinchi urinishda yashil qilish.
- Uch yillik seed'ning aylanma holatini (kim to'ladi, kim qoplandi, kredit qoldig'i, kassa)
  bir joyda ushlab turish.

**Men (model) ataylab qabul qilgan qarorlar — spetsifikatsiyada aniq yozilmagan joylar**

| Holat | Qaror | Sabab |
|---|---|---|
| Daromad/xarajati bo'lmagan oy | `closeMonth()` `null` qaytaradi | Nol summali provodka yozib bo'lmaydi. Reconcile invarianti shu bo'yicha aniqlashtirildi. |
| `reconcile` "bitta pass" talabi | 3 ta aggregation, lekin **oylar soniga bog'liq emas** | Talabning mohiyati — "oyiga bittadan so'rov emas". Struktura tekshiruvlarini bitta `$facet` ga yig'dim. |
| Sana UTC yarim tunda emasligi | **Xato beriladi**, normalizatsiya qilinmaydi | Jimgina to'g'rilash keyinchalik topib bo'lmaydigan xatoga olib keladi. |
| Cash line'da `cfLabel` | `cf` bor joyda **majburiy** qilindi | Spetsifikatsiyada majburiy emas edi, lekin usiz pul oqimi detali `undefined` kalitlar bilan chiqardi. |
| Chiqib ketgan o'quvchiga qaytarish vaqti | Daromadni tan olishdan **keyin**, oyning oxirgi kunida | O'quvchi shu oyda hali o'qigan; faqat keyingi oylar qaytariladi. |

**Model o'zini o'zi tekshirgan joy (eng foydali qaror)**

Doim "TOZA" deb aytadigan `reconcile` hech narsani isbotlamaydi. Shuning uchun
`tests/reconcile.test.ts` ga validatsiyani **chetlab o'tib** (to'g'ridan-to'g'ri MongoDB driver
orqali) uch xil buzilish kiritiladigan testlar qo'shildi: balanslashmagan yozuv, `cf` tegi
yo'q cash line, o'chirilgan closing entry. Uchalasini ham reconcile topadi va tozalangandan
keyin yana "TOZA" bo'ladi. Bu testlarsiz butun reconcile mexanizmi "ishlayotgandek ko'rinuvchi"
kod bo'lib qolardi.

Xuddi shunday, `web/` sahifasi brauzerda ko'rsatilishi bir martalik jsdom skripti bilan
tekshirildi (36 oylik selektor, 3 ta jadval, `= 0 ✓` qatori) — skript keyin o'chirildi, chunki
u yakuniy natijaning bir qismi emas edi.

---

## 4. Commit tarixi

```
chore: project scaffold + mongo
feat: chart of accounts and tiyin money model
feat: double-entry journal with validation
feat: business event to journal mapping
feat: aggregation core and month-end closing
feat: three financial reports
test: five required scenarios
feat: reconcile command with three equalities
feat: 3-year realistic seed
feat: report endpoints
feat: minimal report UI
perf: single-pass aggregation and indexes
docs: model rationale, decisions, ai log
```
