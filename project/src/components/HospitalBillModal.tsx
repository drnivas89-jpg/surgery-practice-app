import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Hospital, MonthlyEntry, Patient, Payment, RevenueTransaction, Surgery } from '@/lib/types';
import { MonthFeeTally, formatMonth } from '@/lib/fees';
import { buildHospitalSummaries, categorizeSurgery } from '@/lib/hospitalSummary';
import { billHtml, monthRange, unpaidMonths } from '@/lib/hospitalBill';
import { safeFileName } from '@/lib/printDoc';
import { todayLocalDateStr } from '@/lib/helpers';
import DocumentModal from './DocumentModal';

interface Props {
  hospitals: Hospital[];
  patients: Patient[];
  payments: Payment[];
  monthlyEntries: MonthlyEntry[];
  revenueTransactions: RevenueTransaction[];
  tally: MonthFeeTally[];
  initialHospitalId?: string;
  initialMonth?: string;
  onClose: () => void;
}

const previousMonth = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function HospitalBillModal({ hospitals, patients, payments, monthlyEntries, revenueTransactions, tally, initialHospitalId, initialMonth, onClose }: Props) {
  const [hospitalId, setHospitalId] = useState(initialHospitalId && initialHospitalId !== 'all' ? initialHospitalId : hospitals[0]?.id || '');
  const [month, setMonth] = useState(initialMonth && initialMonth !== 'all' ? initialMonth : previousMonth());
  const [showNames, setShowNames] = useState(true);
  const [surgeries, setSurgeries] = useState<Surgery[]>([]);
  const today = todayLocalDateStr();
  const { start, end } = monthRange(month);

  useEffect(() => {
    supabase.from('surgeries').select('*').gte('surgery_date', start).lte('surgery_date', end).then(({ data }) => setSurgeries((data as Surgery[]) || []));
  }, [start, end]);

  const hospital = hospitals.find((h) => h.id === hospitalId);
  const patientById = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const summary = useMemo(() => {
    if (!hospital) return null;
    return buildHospitalSummaries({
      hospitals: [hospital], patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance: [],
      rangeStart: start, rangeEnd: end, todayStr: end < today ? end : today,
    })[0];
  }, [hospital, patients, payments, surgeries, monthlyEntries, revenueTransactions, start, end, today]);

  const cases = surgeries
    .filter((s) => patientById.get(s.patient_id)?.hospital_id === hospitalId && s.surgery_date)
    .sort((a, b) => a.surgery_date!.localeCompare(b.surgery_date!))
    .map((s) => ({ date: s.surgery_date!.substring(0, 10), patient: patientById.get(s.patient_id)?.patient_name || '', procedure: s.procedure_name, category: categorizeSurgery(s) }));
  const unpaid = unpaidMonths(tally, today, hospitalId);

  if (!hospital || !summary) return null;
  const balance = Math.max(0, summary.feesGenerated - summary.feesReceived);

  return (
    <DocumentModal
      title={`Monthly bill · ${hospital.name}`}
      fileName={`${safeFileName(hospital.name)}-bill-${month}.pdf`}
      whatsappText={`Professional fee bill for ${formatMonth(month)} — ${hospital.name}. Balance ₹${Math.round(balance).toLocaleString('en-IN')}.`}
      render={(letterhead) => billHtml({ letterhead, hospitalName: hospital.name, month, today, summary, cases, unpaid, showPatientNames: showNames })}
      controls={
        <>
          <select value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} className="form-input w-auto py-1.5 text-sm" aria-label="Hospital">
            {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <input type="month" value={month} max={today.substring(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="form-input w-auto py-1.5 text-sm" aria-label="Month" />
          <label className="inline-flex items-center gap-1.5 text-slate-600">
            <input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} className="w-4 h-4 rounded border-slate-300" /> Patient names
          </label>
        </>
      }
      onClose={onClose}
    />
  );
}
