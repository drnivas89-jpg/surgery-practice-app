export interface Hospital {
  id: string;
  user_id: string;
  name: string;
  // Optional: absent until the gov-holidays migration has been applied.
  is_government?: boolean;
  // Optional: absent until the 20261220 migration has been applied.
  // How this hospital pays: any mix of monthly salary, OP fees and
  // procedure fees. Government hospitals are always salary only.
  monthly_salary?: number | null;
  pay_salary?: boolean;
  pay_op_fees?: boolean;
  pay_procedure_fees?: boolean;
  /** 0 = Sunday … 6 = Saturday. Private hospitals only; default Sunday. */
  weekly_off_day?: number | null;
  // Optional: absent until the 20261224 migration has been applied.
  latitude?: number | null;
  longitude?: number | null;
  geofence_radius_m?: number | null;
  created_at: string;
}

// A row exists only for a named holiday the doctor entered, or to cancel
// a holiday (is_cancelled) — second Saturdays are holidays by default and
// are never stored unless cancelled.
export interface GovHoliday {
  id: string;
  user_id: string;
  holiday_date: string;
  name: string;
  is_cancelled: boolean;
  created_at: string;
}

export interface PrescriptionColumn {
  key: string;
  label: string;
}

export type PrescriptionRow = Record<string, string>;

export interface PrescriptionTableData {
  columns: PrescriptionColumn[];
  rows: PrescriptionRow[];
}

export interface Patient {
  id: string;
  user_id: string;
  hospital_id: string;
  unique_id: string;
  patient_name: string;
  age: number | null;
  sex: 'male' | 'female' | 'other' | null;
  mobile_number: string | null;
  fees: number;
  prescription: string;
  prescription_items: PrescriptionTableData;
  admission_date: string | null;
  discharge_date: string | null;
  follow_up_date: string | null;
  surgery_date: string | null;
  patient_type: 'op' | 'ip' | 'opinion' | null;
  diagnosis: string | null;
  minor_procedure_done: boolean;
  treatment_type: 'surgical' | 'non_surgical' | null;
  discharge_advice: string;
  discharge_summary_path: string | null;
  treatment_photo_paths: string[];
  created_at: string;
  hospital?: Hospital;
}

// leave_type values written going forward use these fixed slugs; rows
// saved before this convention existed may still hold legacy free text
// (e.g. "Sick", "Earned") — classifyLeave() in hospitalSummary.ts handles
// both via substring fallback matching.
export type LeaveTypeSlug = 'casual' | 'week_off' | 'medical' | 'el' | 'pdo' | 'col' | 'permitted' | 'lop';

export interface Attendance {
  id: string;
  user_id: string;
  hospital_id: string;
  attendance_date: string;
  status: 'present' | 'leave' | 'extra_duty';
  duty_type: 'normal' | 'duty' | null;
  duty_subtype: string | null;
  compensated_working_date: string | null;
  leave_type: string | null;
  extra_duty_type: string | null;
  // Free-text occasion/reason for a COL credit (e.g. "Republic Day Duty
  // Compensation") — optional, captured when Extra Duty -> COL is chosen.
  col_reason: string | null;
  notes: string;
  created_at: string;
  hospital?: Hospital;
}

export type ProcedureCategory = 'Major' | 'Minor' | 'Bedside' | 'Endoscopy' | 'Others';

export interface Surgery {
  id: string;
  patient_id: string;
  user_id: string;
  procedure_name: string;
  surgery_type: string;
  procedure_category: ProcedureCategory | null;
  implants: string;
  anaesthesia_type: string;
  procedure_notes: string;
  surgery_date: string | null;
  image_paths: string[];
  consent_image_paths: string[];
  role: 'done_by_me' | 'assisted_by_me' | null;
  outcome: string | null;
  // Optional: absent until the 20261118 migration has been applied.
  clavien_dindo?: string | null;
  complications?: string | null;
  // Optional: absent until the 20261202 migration has been applied.
  wound_infection?: boolean | null;
  readmission_30d?: boolean | null;
  length_of_stay?: number | null;
  topic_tags?: string[];
  operative_findings?: string;
  op_note_path?: string | null;
  // Optional: absent until the 20261221 migration has been applied.
  implant_brand?: string | null;
  implant_size?: string | null;
  implant_batch?: string | null;
  created_at: string;
}

export interface ConsentProforma {
  id: string;
  procedure_name: string;
  language: string;
  content: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FollowUp {
  id: string;
  patient_id: string;
  user_id: string;
  type: 'fnac' | 'biopsy' | null;
  report_number: string;
  lab: string;
  year: number | null;
  findings: string;
  report_image_paths: string[];
  created_at: string;
}

export interface FollowUpVisit {
  id: string;
  patient_id: string;
  user_id: string;
  visit_date: string;
  notes: string;
  prescription_items: PrescriptionTableData;
  created_at: string;
}

export interface Payment {
  id: string;
  patient_id: string;
  user_id: string;
  hospital_id: string;
  amount: number;
  payment_date: string;
  notes: string;
  created_at: string;
  patient?: Patient;
}

export interface MonthlyEntry {
  id: string;
  user_id: string;
  hospital_id: string;
  month: string;
  entry_date: string | null;
  op_patients: number;
  ip_patients: number;
  opinion_patients: number;
  fees_generated: number;
  fees_received: number;
  // Optional: absent until the 20261127 migration has been applied.
  procedures_major?: number;
  procedures_minor?: number;
  procedures_bedside?: number;
  procedures_endoscopy?: number;
  // Optional: absent until the 20261220 migration has been applied.
  procedure_fees?: number;
  notes: string;
  created_at: string;
  hospital?: Hospital;
}

export interface SurgeryType {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
}

export interface Investigation {
  id: string;
  user_id: string;
  patient_id: string;
  investigation_name: string;
  investigation_date: string | null;
  value: string;
  notes: string;
  attachment_paths: string[];
  created_at: string;
}

export interface Vitals {
  id: string;
  user_id: string;
  patient_id: string;
  recorded_at: string;
  bp_systolic: number | null;
  bp_diastolic: number | null;
  pulse: number | null;
  temperature: number | null;
  spo2: number | null;
  respiratory_rate: number | null;
  notes: string;
  created_at: string;
}

export interface HospitalRevenue {
  hospital: Hospital;
  totalFees: number;
  totalReceived: number;
  totalPending: number;
  patientCount: number;
}

export interface Collaborator {
  id: string;
  owner_user_id: string;
  invited_email: string;
  invited_user_id: string | null;
  status: 'pending' | 'accepted' | 'revoked' | 'declined';
  created_at: string;
  responded_at: string | null;
}

export interface ClassEntry {
  id: string;
  user_id: string;
  hospital_id: string | null;
  class_date: string | null;
  class_time: string;
  class_type: string;
  audience: string;
  topic: string;
  location: string;
  presenter: string;
  category: string;
  ppt_path: string | null;
  ppt_paths: string[];
  notes: string;
  created_at: string;
  hospital?: Hospital;
}

export interface RevenueTransaction {
  id: string;
  user_id: string;
  hospital_id: string;
  entry_date: string;
  description: string;
  amount_generated: number;
  amount_received: number;
  op_count: number;
  ip_count: number;
  opinion_count: number;
  created_at: string;
  hospital?: Hospital;
}

export interface Publication {
  id: string;
  user_id: string;
  publication_type: string;
  topic: string;
  author_details: string;
  month: number | null;
  year: number | null;
  platform: string;
  file_path: string | null;
  notes: string;
  created_at: string;
}

// ---- Phase 2 (20261221 migration) ----

export const EXPENSE_CATEGORIES = ['Conference', 'CME / course', 'Instruments', 'Travel', 'Indemnity insurance', 'Books / subscriptions', 'Membership', 'Other'] as const;

export interface Expense {
  id: string;
  user_id: string;
  expense_date: string;
  category: string;
  description: string;
  amount: number;
  hospital_id: string | null;
  created_at: string;
}

export interface TdsEntry {
  id: string;
  user_id: string;
  hospital_id: string;
  entry_date: string;
  amount: number;
  notes: string;
  created_at: string;
}

export const PREOP_CHECKLIST = [
  { key: 'investigations', label: 'Investigations done' },
  { key: 'fitness', label: 'Anaesthesia fitness' },
  { key: 'consent', label: 'Consent taken' },
  { key: 'blood', label: 'Blood arranged' },
] as const;
export type PreopKey = (typeof PREOP_CHECKLIST)[number]['key'];

export interface PlannedSurgery {
  id: string;
  user_id: string;
  hospital_id: string | null;
  patient_id: string | null;
  patient_name: string;
  procedure_name: string;
  planned_date: string | null;
  /** true = done, false = still needed; a missing key = not needed for this case. */
  checklist: Partial<Record<PreopKey, boolean>>;
  notes: string;
  status: 'planned' | 'done' | 'cancelled';
  created_at: string;
}

/** One stay at a hospital (entry → exit). exited_at is null while still there. */
export interface HospitalVisit {
  id: string;
  user_id: string;
  hospital_id: string;
  entered_at: string;
  exited_at: string | null;
  source: 'auto' | 'manual';
  verified: boolean;
  notes: string;
  created_at: string;
}
