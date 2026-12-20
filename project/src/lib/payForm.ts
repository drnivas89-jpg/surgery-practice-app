// Form state for a hospital's pay settings (see salary.ts for the rules).

export interface PayForm {
  salary: boolean;
  opFees: boolean;
  procedureFees: boolean;
  monthlySalary: string;
  weeklyOffDay: number;
}

export const DEFAULT_PAY_FORM: PayForm = { salary: false, opFees: true, procedureFees: true, monthlySalary: '', weeklyOffDay: 0 };

export function payFormFromHospital(h: { is_government?: boolean; monthly_salary?: number | null; pay_salary?: boolean; pay_op_fees?: boolean; pay_procedure_fees?: boolean; weekly_off_day?: number | null }): PayForm {
  const anySet = h.pay_salary != null || h.pay_op_fees != null || h.pay_procedure_fees != null;
  return {
    salary: h.is_government ? true : anySet ? !!h.pay_salary : false,
    opFees: anySet ? !!h.pay_op_fees : true,
    procedureFees: anySet ? !!h.pay_procedure_fees : true,
    monthlySalary: h.monthly_salary ? String(h.monthly_salary) : '',
    weeklyOffDay: h.weekly_off_day ?? 0,
  };
}

/** Columns to save. Government hospitals are always salary only. */
export function payFormPayload(f: PayForm, isGovernment: boolean) {
  return {
    pay_salary: isGovernment ? true : f.salary,
    pay_op_fees: isGovernment ? false : f.opFees,
    pay_procedure_fees: isGovernment ? false : f.procedureFees,
    monthly_salary: (isGovernment || f.salary) ? (parseFloat(f.monthlySalary) || 0) : null,
    weekly_off_day: f.weeklyOffDay,
  };
}

export const payError = (message: string) =>
  /pay_|monthly_salary|weekly_off/.test(message)
    ? 'Pay settings need the latest database update (20261220 migration) — run it in Supabase first.'
    : message;
