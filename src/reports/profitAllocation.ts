/**
 * Investor ulushi — DECISIONS.md dagi qarorning ishlaydigan ko'rinishi.
 *
 * MUHIM: bu hisobot HISOBLANADI, SAQLANMAYDI va HECH QANDAY PROVODKA YOZMAYDI.
 * Tasdiqlanmagan da'vo majburiyat emas; uni 2xxx hisobga yozish kapitalni sun'iy
 * kamaytirardi. Shu sabab uchala mavjud hisobot va uchala tenglik bu funksiyadan
 * umuman ta'sirlanmaydi.
 *
 * Qabul qilingan qarorlar (batafsil — DECISIONS.md):
 *   Baza          : P&L'dagi sof foyda (mavjud hisobot bilan bir xil manba)
 *   Taqsimlash    : kiritilgan kapitalga (3000) pro-rata, oy oxiridagi qoldiq bo'yicha
 *   Zarar oyi     : ulush manfiy hisoblanadi va kümulyativ yuritiladi
 */

import { A, EXPENSE_ACCOUNTS, REVENUE_ACCOUNTS } from '../domain/accounts';
import type { Tiyin } from '../domain/money';
import { assertPeriod, type Period } from '../domain/period';
import { loadTotals } from '../ledger/totals';
import { Investor } from '../models/Investor';
import { JournalEntry } from '../models/JournalEntry';

export interface InvestorAllocation {
  investorId: string;
  name: string;
  /** Oy oxiridagi kiritilgan kapital (3000 hisobidagi shu investor ulushi). */
  contributedCapital: Tiyin;
  /** Ulush foizi, asosiy punktda (10 000 = 100.00%). */
  sharePercentBp: number;
  /** Shu oyning ulushi (zarar oyida manfiy). */
  monthlyShare: Tiyin;
  /** Boshidan shu oygacha jamlangan ulush. */
  cumulativeShare: Tiyin;
}

export interface ProfitAllocationReport {
  period: Period;
  netProfit: Tiyin;
  totalContributedCapital: Tiyin;
  investors: InvestorAllocation[];
  basis: 'p&l_net_profit';
  method: 'pro_rata_contributed_capital_month_end';
  posted: false;
  note: string;
}

/**
 * `total` ni og'irliklarga YO'QOTISHSIZ taqsimlaydi: Σ ulushlar === total, aniq.
 * BigInt ishlatiladi, chunki total × og'irlik 2^53 dan oshib ketishi mumkin.
 * Qoldiq tiyinlar eng katta kasr qismiga ega ulushlarga bittadan beriladi.
 */
export function allocateProRata(total: Tiyin, weights: Tiyin[]): Tiyin[] {
  const weightSum = weights.reduce((acc, w) => acc + w, 0);
  if (weightSum <= 0 || weights.length === 0) return weights.map(() => 0);

  const sign = total < 0 ? -1 : 1;
  const totalAbs = BigInt(Math.abs(total));
  const sum = BigInt(weightSum);

  const shares = weights.map((w) => (totalAbs * BigInt(w)) / sum);
  const remainders = weights.map((w) => (totalAbs * BigInt(w)) % sum);

  let left = totalAbs - shares.reduce((acc, s) => acc + s, 0n);
  const order = remainders
    .map((remainder, index) => ({ remainder, index }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (let i = 0; left > 0n; i++, left--) shares[order[i % order.length].index] += 1n;

  return shares.map((s) => sign * Number(s));
}

export async function profitAllocation(period: Period): Promise<ProfitAllocationReport> {
  assertPeriod(period);

  // 1-so'rov: shu oygacha bo'lgan barcha oylik totals (sof foyda uchun).
  // 2-so'rov: 3000 hisobiga investor kesimida tushgan kapital, oy bo'yicha.
  const [rows, capitalRows, investors] = await Promise.all([
    loadTotals({ to: period }),
    JournalEntry.aggregate<{ _id: { period: Period; investorId: string }; amount: number }>([
      { $match: { 'lines.accountCode': A.INVESTOR_KAPITALI, period: { $lte: period } } },
      { $unwind: '$lines' },
      { $match: { 'lines.accountCode': A.INVESTOR_KAPITALI } },
      {
        $group: {
          _id: { period: '$period', investorId: '$sourceId' },
          amount: { $sum: { $subtract: ['$lines.credit', '$lines.debit'] } },
        },
      },
    ]),
    Investor.find().lean(),
  ]);

  const periods = [...new Set(rows.map((r) => r.period))].sort();

  // Oy bo'yicha sof foyda (faqat biznes provodkalari — P&L bilan bir xil manba).
  const netProfitByPeriod = new Map<Period, Tiyin>();
  for (const row of rows) {
    if (row.closing) continue;
    let delta = 0;
    if (REVENUE_ACCOUNTS.includes(row.accountCode)) delta = row.credit - row.debit;
    else if (EXPENSE_ACCOUNTS.includes(row.accountCode)) delta = -(row.debit - row.credit);
    else continue;
    netProfitByPeriod.set(row.period, (netProfitByPeriod.get(row.period) ?? 0) + delta);
  }

  const ids = investors.map((i) => i._id);
  const capitalDelta = new Map<Period, Map<string, Tiyin>>();
  for (const row of capitalRows) {
    const investorId = row._id.investorId ?? 'noma\'lum';
    let byInvestor = capitalDelta.get(row._id.period);
    if (!byInvestor) capitalDelta.set(row._id.period, (byInvestor = new Map()));
    byInvestor.set(investorId, (byInvestor.get(investorId) ?? 0) + row.amount);
  }

  // Har oy bo'yicha yurib boramiz: oy oxiridagi kapital → o'sha oy foydasining ulushi.
  const capital = new Map<string, Tiyin>(ids.map((id) => [id, 0]));
  const cumulative = new Map<string, Tiyin>(ids.map((id) => [id, 0]));
  let monthly = new Map<string, Tiyin>(ids.map((id) => [id, 0]));
  let netProfit = 0;

  for (const p of periods) {
    for (const [investorId, delta] of capitalDelta.get(p) ?? []) {
      capital.set(investorId, (capital.get(investorId) ?? 0) + delta);
    }
    netProfit = netProfitByPeriod.get(p) ?? 0;
    const weights = ids.map((id) => capital.get(id) ?? 0);
    const shares = allocateProRata(netProfit, weights);
    monthly = new Map(ids.map((id, index) => [id, shares[index]]));
    for (const [index, id] of ids.entries()) {
      cumulative.set(id, (cumulative.get(id) ?? 0) + shares[index]);
    }
    if (p === period) break;
  }

  const totalContributedCapital = ids.reduce((acc, id) => acc + (capital.get(id) ?? 0), 0);

  return {
    period,
    netProfit,
    totalContributedCapital,
    investors: investors.map((investor) => {
      const contributedCapital = capital.get(investor._id) ?? 0;
      return {
        investorId: investor._id,
        name: investor.name,
        contributedCapital,
        sharePercentBp:
          totalContributedCapital === 0
            ? 0
            : Math.round((contributedCapital / totalContributedCapital) * 10_000),
        monthlyShare: monthly.get(investor._id) ?? 0,
        cumulativeShare: cumulative.get(investor._id) ?? 0,
      };
    }),
    basis: 'p&l_net_profit',
    method: 'pro_rata_contributed_capital_month_end',
    posted: false,
    note:
      'Informatsion hisobot: provodka YOZILMAGAN. Direktor tasdiqlaganda alohida ' +
      'dividend_declared hodisasi sifatida qo\'shiladi (DECISIONS.md).',
  };
}
