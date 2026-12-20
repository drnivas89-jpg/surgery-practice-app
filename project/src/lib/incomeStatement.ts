import type { Expense, TdsEntry } from './types';
import type { MonthFeeTally } from './fees';
import type { MonthSalary } from './salary';
import { fyStartYear } from './fees';

// Year-end income statement for one Indian financial year (April–March):
// per hospital salary, fees and TDS, then professional expenses, then net.
// A summary for the doctor and their tax consultant — not tax advice.

export interface StatementHospitalRow {
  hospitalId: string;
  salary: number;
  feesBilled: number;
  feesReceived: number;
  feesPending: number;
  tds: number;
}

export interface IncomeStatement {
  fyStart: number;
  hospitals: StatementHospitalRow[];
  expensesByCategory: { category: string; amount: number }[];
  totals: { salary: number; feesBilled: number; feesReceived: number; feesPending: number; tds: number; grossIncome: number; expenses: number; netIncome: number };
}

const inFy = (date: string, fy: number) => fyStartYear(date) === fy;

export function buildIncomeStatement(params: {
  fyStart: number;
  hospitalIds: string[];
  feeTally: MonthFeeTally[];
  salaries: MonthSalary[];
  expenses: Pick<Expense, 'expense_date' | 'category' | 'amount'>[];
  tds: Pick<TdsEntry, 'hospital_id' | 'entry_date' | 'amount'>[];
}): IncomeStatement {
  const { fyStart: fy } = params;
  const hospitals = params.hospitalIds.map((id) => {
    const fees = params.feeTally.filter((t) => t.hospitalId === id && inFy(t.month, fy));
    return {
      hospitalId: id,
      salary: params.salaries.filter((s) => s.hospitalId === id && inFy(s.month, fy)).reduce((s, r) => s + r.earned, 0),
      feesBilled: fees.reduce((s, r) => s + r.generated, 0),
      feesReceived: fees.reduce((s, r) => s + r.received, 0),
      feesPending: fees.reduce((s, r) => s + r.pending, 0),
      tds: params.tds.filter((t) => t.hospital_id === id && inFy(t.entry_date, fy)).reduce((s, t) => s + Number(t.amount || 0), 0),
    };
  }).filter((h) => h.salary || h.feesBilled || h.feesReceived || h.tds);

  const byCat = new Map<string, number>();
  params.expenses.filter((e) => inFy(e.expense_date, fy)).forEach((e) => byCat.set(e.category || 'Other', (byCat.get(e.category || 'Other') || 0) + Number(e.amount || 0)));
  const expensesByCategory = [...byCat.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);

  const sum = (k: keyof StatementHospitalRow) => hospitals.reduce((s, h) => s + (h[k] as number), 0);
  const salary = sum('salary');
  const feesReceived = sum('feesReceived');
  const expenses = expensesByCategory.reduce((s, e) => s + e.amount, 0);
  // Income counted as salary + fees actually received.
  const grossIncome = salary + feesReceived;
  return {
    fyStart: fy,
    hospitals,
    expensesByCategory,
    totals: { salary, feesBilled: sum('feesBilled'), feesReceived, feesPending: sum('feesPending'), tds: sum('tds'), grossIncome, expenses, netIncome: grossIncome - expenses },
  };
}
