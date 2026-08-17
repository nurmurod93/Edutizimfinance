# DECISIONS.md — investor ulushi

> **Talab:** *"Har oyda foydadan menga tegishli ulushni hisoblab, hisobotda ko'rsatinglar."*

Bu talab bir jumla, lekin ichida kamida uchta bir-biriga o'xshamaydigan so'rov bor. Quyida —
kimga qanday savol berishim, javob kutmasdan qabul qilgan qarorlarim va ularning modelga ta'siri.

---

## 1. Kimga qanday savol beraman

### Investorga / ta'sischiga

1. **"Ulush" — bu nima?** (a) hisobotdagi informatsion qatormi, (b) har oy e'lon qilinadigan va
   to'lanishi shart bo'lgan majburiyatmi, yoki (c) haqiqiy pul to'lovimi? Uchtasi **uch xil
   provodka**: (a) — hech qanday provodka yo'q; (b) — `Dr 3910 → Cr 2300` (majburiyat paydo
   bo'ladi); (c) — bunga qo'shimcha `Dr 2300 → Cr 1010` (pul chiqadi, `cf: financing`).
2. **Foizni nima belgilaydi:** shartnomadagi qat'iy foizmi yoki kiritilgan kapitalga pro-rata?
   Agar pro-rata bo'lsa — oy oxiridagi kapital qoldig'i bo'yichami yoki kunlar bo'yicha
   o'rtacha og'irliklanganmi? (2024-04 dagi kapital kiritilishi shu savolni amaliy qiladi.)
3. **Baza qaysi ko'rsatkich:** P&L'dagi sof foydami, yoki kredit foizi / soliqdan oldingi
   foydami (EBIT)? Bizda 2023-04 dan 2024-11 gacha oyiga 1.5–3 mln kredit foizi bor — baza
   tanlovi ulushni sezilarli o'zgartiradi.
4. **Zarar chiqqan oyda nima bo'ladi:** ulush 0 mi, yoki manfiy bo'lib keyingi oy foydasidan
   qoplanadimi (loss carryforward)?
5. **Qaysi oydan kuchga kiradi:** birinchi kapital kiritilgan oydanmi yoki shartnoma
   sanasidanmi? Retroaktiv qayta hisob kerakmi?
6. **2024-04 dagi qo'shimcha 150 mln dan keyin foiz qayta hisoblanadimi?** Agar qat'iy foiz
   bo'lsa — u o'zgarmaydi, ya'ni qo'shimcha kapital investorga hech narsa bermaydi. Bu
   shartnomada aniq yozilganmi?

### Ta'sischiga / direktorga

7. **Barcha investorlarning jami ulushi necha foiz? Cap table qayerda va uni kim tasdiqlaydi?
   Imzolangan hujjat bormi?** Hozircha faqat 3000-hisobga tushgan pul ma'lum — bu egalik
   ulushi emas.
8. **"Hisobotda ko'rsatish" — kim ko'radi?** Har investor faqat o'zinikinimi yoki hammasini?
   (Bu auth talabini keltirib chiqaradi, hozir doiradan tashqarida.)
9. **Priority / preferred return, hurdle rate bormi?** Ya'ni ba'zi investor boshqasidan
   oldin oladimi?

---

## 2. Javob kutmasdan qabul qilgan qarorlarim

**v1 da bu FAQAT informatsion hisobot qatori — provodka yozilmaydi.**
Sabab: tasdiqlanmagan da'vo majburiyat emas. Uni `2xxx` hisobga yozish kapitalni sun'iy
kamaytiradi va tasdiqlanmagan raqam balansga kirib qoladi — keyin uni ortga qaytarish
retroaktiv tuzatish talab qiladi. Direktor tasdiqlaganda bu alohida biznes hodisa
(`dividend_declared`) sifatida qo'shiladi.

| Savol | v1 qarori | Sabab |
|---|---|---|
| Baza | **P&L'dagi sof foyda** | Mavjud hisobot bilan **bir xil manba** — ikkita "foyda" raqami paydo bo'lmasin. |
| Taqsimlash | Kiritilgan kapitalga (3000) **pro-rata**, **oy oxiridagi qoldiq** bo'yicha | Eng sodda va tekshirib bo'ladigan qoida. Kunlar bo'yicha og'irliklash — v2. |
| Zarar oyi | Ulush **manfiy** hisoblanadi va **kümulyativ** yuritiladi | Aks holda foyda-zarar navbatlashganda investor haqiqiy natijadan ko'proq oladi. Hisobotda ham oylik, ham kümulyativ raqam ko'rsatiladi. |
| Yaxlitlash | Ulushlar yig'indisi sof foydaga **aynan** teng bo'ladi | `allocateProRata()` BigInt bilan ishlaydi, qoldiq tiyinlar eng katta kasr qismiga tarqatiladi. Bir tiyin ham yo'qolmaydi. |

---

## 3. Ma'lumotlar modeliga ta'siri

Qo'shilgan / o'zgargan:

- Yangi `investors` collection: `{ _id, name, sharePercent?, startDate }`. `sharePercent`
  hozircha **bo'sh** — qat'iy foiz shartnoma bilan tasdiqlanganda to'ldiriladi.
- Kapital provodkalarida `sourceId = investorId` (allaqachon bor edi) → 3000-hisob **investor
  kesimida** hisoblanadi, qo'shimcha jadval kerak emas.
- Yangi endpoint `GET /api/reports/profit-allocation?period=YYYY-MM` — **hisoblanadi,
  saqlanmaydi**. Ikkita aggregation: sof foyda (P&L bilan bir xil manba) va investor kesimidagi
  kapital.

O'zgarmagan:

- **Uchta mavjud hisobot va uchta tenglik umuman o'zgarmaydi** — provodka yozilmagani uchun
  bu matematik kafolat, "tekshirdim, buzilmadi" emas.

Agar keyinchalik (b) yoki (c) variantiga o'tilsa, ikkita yangi hisob kerak bo'ladi:

| Kod | Nomi | Type |
|---|---|---|
| 2300 | To'lanadigan dividend | liability |
| 3910 | E'lon qilingan dividend | equity (contra) |

Balans tenglamasi shular orqali saqlanadi: e'lon qilish `Dr 3910 → Cr 2300` kapitalni kamaytirib,
majburiyatni oshiradi; to'lash `Dr 2300 → Cr 1010` (`cf: financing`) majburiyatni yopadi.
Closing entry 3910 ga tegmaydi — u 3900 dan alohida yuritiladi, shunda "sof foyda = Δ3900"
tekshiruvi buzilmaydi.

---

## 4. Birinchi versiyaga kiritmayman

Haqiqiy dividend to'lovi oqimi · dividend soliqlari · preferred return / hurdle rate ·
ulush transferi (investor ulushini sotsa) · kunlar bo'yicha og'irliklangan kapital ·
investorga alohida ko'rish huquqi (auth doiradan tashqarida).

---

## 5. Hozir nima ishlayapti

```bash
curl "http://localhost:3000/api/reports/profit-allocation?period=2025-12"
```

```json
{
  "period": "2025-12",
  "netProfit": 10284180000,
  "totalContributedCapital": 85000000000,
  "investors": [
    { "investorId": "inv-1", "contributedCapital": 65000000000, "sharePercentBp": 7647,
      "monthlyShare": 7864372941, "cumulativeShare": 271352566337 },
    { "investorId": "inv-2", "contributedCapital": 20000000000, "sharePercentBp": 2353,
      "monthlyShare": 2419807059, "cumulativeShare": 93445594058 }
  ],
  "posted": false
}
```

Tekshiruv: `7 864 372 941 + 2 419 807 059 = 10 284 180 000` — aynan sof foyda.
Kümulyativ ulushlar yig'indisi `364 798 160 395` — aynan 3900 (taqsimlanmagan foyda) balansi.
`"posted": false` — provodka yozilmagan.
