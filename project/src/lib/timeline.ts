import type { FollowUp, FollowUpVisit, Investigation, Patient, Payment, Surgery } from './types';

// One scrolling, date-ordered history of a patient: registration, admission,
// surgery, investigations, HPE, visits, discharge, payments and photos.

export type TimelineKind = 'registered' | 'admitted' | 'surgery' | 'investigation' | 'pathology' | 'visit' | 'discharged' | 'payment' | 'follow_up_due';

export interface TimelineEvent {
  date: string; // yyyy-mm-dd
  kind: TimelineKind;
  title: string;
  detail: string;
  photos?: number;
}

const day = (s: string | null | undefined) => (s ? s.substring(0, 10) : '');

export interface TimelineSources {
  patient: Patient;
  /** Earlier/later episodes of the same patient (same unique ID). */
  otherEpisodes?: Pick<Patient, 'id' | 'created_at' | 'diagnosis' | 'patient_type'>[];
  surgeries: Surgery[];
  investigations: Investigation[];
  pathology: FollowUp[];
  visits: FollowUpVisit[];
  payments: Payment[];
  today: string;
}

const typeLabel = (t: Patient['patient_type']) => (t === 'op' ? 'OP' : t === 'ip' ? 'IP' : t === 'opinion' ? 'Opinion' : 'Case');

export function buildTimeline(src: TimelineSources): TimelineEvent[] {
  const p = src.patient;
  const ev: TimelineEvent[] = [];
  const push = (e: TimelineEvent) => { if (e.date) ev.push(e); };

  push({ date: day(p.created_at), kind: 'registered', title: `Registered · ${typeLabel(p.patient_type)}`, detail: p.diagnosis || '' });
  (src.otherEpisodes || []).filter((e) => e.id !== p.id).forEach((e) =>
    push({ date: day(e.created_at), kind: 'registered', title: `Earlier/other episode · ${typeLabel(e.patient_type)}`, detail: e.diagnosis || '' }));
  push({ date: day(p.admission_date), kind: 'admitted', title: 'Admitted', detail: '' });
  src.surgeries.forEach((s) => push({
    date: day(s.surgery_date), kind: 'surgery', title: s.procedure_name || 'Surgery',
    detail: [s.procedure_category, s.anaesthesia_type, s.role === 'assisted_by_me' ? 'Assisted' : ''].filter(Boolean).join(' · '),
    photos: (s.image_paths || []).length || undefined,
  }));
  src.investigations.forEach((i) => push({
    date: day(i.investigation_date || i.created_at), kind: 'investigation', title: i.investigation_name,
    detail: i.value || '', photos: (i.attachment_paths || []).length || undefined,
  }));
  src.pathology.forEach((f) => push({
    date: f.year && !f.created_at ? `${f.year}-01-01` : day(f.created_at), kind: 'pathology',
    title: `${f.type === 'fnac' ? 'FNAC' : 'HPE / Biopsy'}${f.report_number ? ` · ${f.report_number}` : ''}`,
    detail: f.findings || 'Report awaited', photos: (f.report_image_paths || []).length || undefined,
  }));
  src.visits.forEach((v) => push({ date: day(v.visit_date), kind: 'visit', title: 'Follow-up visit', detail: v.notes || '' }));
  push({ date: day(p.discharge_date), kind: 'discharged', title: 'Discharged', detail: p.discharge_advice || '' });
  src.payments.forEach((pay) => push({ date: day(pay.payment_date), kind: 'payment', title: `Payment ₹${Number(pay.amount).toLocaleString('en-IN')}`, detail: pay.notes || '' }));
  if (p.follow_up_date && p.follow_up_date >= src.today) {
    push({ date: day(p.follow_up_date), kind: 'follow_up_due', title: 'Follow-up due', detail: '' });
  }

  // Newest first; on the same day, keep the natural order of care.
  const order: TimelineKind[] = ['registered', 'admitted', 'investigation', 'surgery', 'pathology', 'visit', 'discharged', 'payment', 'follow_up_due'];
  return ev.sort((a, b) => b.date.localeCompare(a.date) || order.indexOf(b.kind) - order.indexOf(a.kind));
}
