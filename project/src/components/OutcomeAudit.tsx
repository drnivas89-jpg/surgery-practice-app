import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Hospital } from '@/lib/types';
import { todayLocalDateStr } from '@/lib/helpers';
import { matchPreset, Preset, presetLabel, presetRange } from '@/lib/periods';
import { AuditCase, AuditRow, buildAudit, filterCases, fmtRate, GRADE_KEYS, procedureKey } from '@/lib/outcomeAudit';
import { esc, letterheadHtml, footerHtml } from '@/lib/printDoc';
import { FileSpreadsheet, FileText, ShieldAlert } from 'lucide-react';
import DocumentModal from './DocumentModal';

const PRESETS: Preset[] = ['month', 'last6', 'year', 'fy', 'all'];
const gradeLabel = (g: string) => (g === 'none' ? 'None' : g === 'unrecorded' ? 'Not graded' : g);

// Outcome audit report: Clavien–Dindo grades, wound infection, 30-day
// readmission and length of stay, per procedure, filtered by procedure,
// hospital and period. PDF or Excel.
export default function OutcomeAudit({ hospitals }: { hospitals: Hospital[] }) {
  const today = todayLocalDateStr();
  const [cases, setCases] = useState<AuditCase[]>([]);
  const [available, setAvailable] = useState(true);
  const [procedure, setProcedure] = useState('');
  const [hospitalId, setHospitalId] = useState('');
  const [range, setRange] = useState(() => presetRange('year', today));
  const [showPdf, setShowPdf] = useState(false);

  useEffect(() => {
    supabase
      .from('surgeries')
      .select('procedure_name, surgery_date, clavien_dindo, wound_infection, readmission_30d, length_of_stay, patient:patients(hospital_id)')
      .then(({ data, error }) => {
        if (error) { setAvailable(false); return; }
        setCases((data || []).map((s) => {
          const r = s as unknown as { procedure_name: string; surgery_date: string | null; clavien_dindo: string | null; wound_infection: boolean | null; readmission_30d: boolean | null; length_of_stay: number | null; patient: { hospital_id: string } | null };
          return { procedure: r.procedure_name || '', hospitalId: r.patient?.hospital_id || null, date: r.surgery_date, clavien: r.clavien_dindo, woundInfection: r.wound_infection, readmission: r.readmission_30d, stay: r.length_of_stay };
        }));
      });
  }, []);

  const procedures = useMemo(() => {
    const m = new Map<string, string>();
    cases.forEach((c) => { const k = procedureKey(c.procedure); if (k && !m.has(k)) m.set(k, c.procedure.trim()); });
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [cases]);

  const audit = useMemo(() => buildAudit(filterCases(cases, { procedure, hospitalId, start: range.start, end: range.end })), [cases, procedure, hospitalId, range]);
  const preset = matchPreset(range.start, range.end, today);
  const periodText = preset ? presetLabel(preset, today) : `${range.start} to ${range.end}`;
  const hospitalText = hospitals.find((h) => h.id === hospitalId)?.name || 'All hospitals';
  const filterText = `${procedure || 'All procedures'} · ${hospitalText} · ${periodText}`;

  const exportExcel = async () => {
    const XLSX = await import('xlsx');
    const { saveAs } = await import('file-saver');
    const head = ['Procedure', 'Cases', ...GRADE_KEYS.map((g) => `C-D ${gradeLabel(g)}`), 'Any complication %', 'Major (≥ IIIa) %', 'Mortality %', 'Wound infection %', 'Wound infection recorded', 'Readmission 30d %', 'Readmission recorded', 'Mean stay (days)', 'Median stay (days)', 'Stay recorded'];
    const line = (r: AuditRow) => [r.procedure, r.cases, ...GRADE_KEYS.map((g) => r.grades[g]), r.anyComplication.pct ?? '', r.major.pct ?? '', r.mortality.pct ?? '', r.woundInfection.pct ?? '', r.woundInfection.recorded, r.readmission.pct ?? '', r.readmission.recorded, r.stayMean ?? '', r.stayMedian ?? '', r.stayRecorded];
    const aoa = [['Outcome audit'], [filterText], [], head, ...audit.rows.map(line), line(audit.total)];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Outcome audit');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([out], { type: 'application/octet-stream' }), `outcome-audit-${today}.xlsx`);
  };

  const pdfHtml = (lh: Parameters<typeof letterheadHtml>[0]) => {
    const row = (r: AuditRow, bold = false) => `<tr${bold ? ' class="total"' : ''}><td>${esc(r.procedure)}</td><td class="num">${r.cases}</td>${GRADE_KEYS.map((g) => `<td class="num">${r.grades[g] || ''}</td>`).join('')}<td class="num">${esc(fmtRate(r.major))}</td><td class="num">${esc(fmtRate(r.woundInfection))}</td><td class="num">${esc(fmtRate(r.readmission))}</td><td class="num">${r.stayMean ?? '—'} / ${r.stayMedian ?? '—'}</td></tr>`;
    return `${letterheadHtml(lh)}
      <div class="title">Surgical outcome audit</div>
      <p class="muted" style="text-align:center">${esc(filterText)} · ${audit.total.cases} cases</p>
      <h2>Summary</h2>
      <table><tbody>
        <tr><td>Cases</td><td class="num">${audit.total.cases}</td></tr>
        <tr><td>Any complication (Clavien–Dindo I–V)</td><td class="num">${esc(fmtRate(audit.total.anyComplication))}</td></tr>
        <tr><td>Major complication (grade IIIa or worse)</td><td class="num">${esc(fmtRate(audit.total.major))}</td></tr>
        <tr><td>Mortality (grade V)</td><td class="num">${esc(fmtRate(audit.total.mortality))}</td></tr>
        <tr><td>Wound infection</td><td class="num">${esc(fmtRate(audit.total.woundInfection))}</td></tr>
        <tr><td>Readmission within 30 days</td><td class="num">${esc(fmtRate(audit.total.readmission))}</td></tr>
        <tr><td>Length of stay, mean / median (days)</td><td class="num">${audit.total.stayMean ?? '—'} / ${audit.total.stayMedian ?? '—'} (${audit.total.stayRecorded} recorded)</td></tr>
      </tbody></table>
      <h2>By procedure</h2>
      <table style="font-size:11px"><thead><tr><th>Procedure</th><th class="num">n</th>${GRADE_KEYS.map((g) => `<th class="num">${esc(gradeLabel(g))}</th>`).join('')}<th class="num">Major</th><th class="num">Wound inf.</th><th class="num">Readmit</th><th class="num">Stay mean/median</th></tr></thead>
      <tbody>${audit.rows.map((r) => row(r)).join('')}${row(audit.total, true)}</tbody></table>
      <p class="muted" style="font-size:11px;margin-top:8px">Rates are worked out from the cases where the item was recorded (shown in brackets). Major = Clavien–Dindo IIIa or worse.</p>
      ${footerHtml(lh)}`;
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <ShieldAlert className="w-4 h-4 text-rose-500" />
        <h2 className="font-semibold text-slate-700">Outcome audit</h2>
        <div className="ml-auto flex gap-2">
          <button onClick={() => setShowPdf(true)} disabled={!audit.total.cases} className="btn-secondary py-1.5 text-sm"><FileText className="w-4 h-4" /> PDF</button>
          <button onClick={exportExcel} disabled={!audit.total.cases} className="btn-secondary py-1.5 text-sm"><FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Excel</button>
        </div>
      </div>
      {!available ? (
        <p className="text-sm text-amber-700 bg-amber-50 rounded-lg p-3">Run the 20261202 database update to record wound infection, readmission and length of stay.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            <select value={procedure} onChange={(e) => setProcedure(e.target.value)} className="form-input w-auto text-sm py-1.5" aria-label="Procedure">
              <option value="">All procedures</option>
              {procedures.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} className="form-input w-auto text-sm py-1.5" aria-label="Hospital">
              <option value="">All hospitals</option>
              {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            {PRESETS.map((p) => (
              <button key={p} onClick={() => setRange(presetRange(p, today))} className={`text-xs font-semibold rounded-full px-3 py-1.5 ${preset === p ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{presetLabel(p, today)}</button>
            ))}
            <input type="date" value={range.start} onChange={(e) => setRange((r) => ({ ...r, start: e.target.value }))} className="form-input w-auto text-sm py-1.5" aria-label="From" />
            <input type="date" value={range.end} onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))} className="form-input w-auto text-sm py-1.5" aria-label="To" />
          </div>

          {audit.total.cases === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No cases for these filters.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
                {[
                  ['Cases', String(audit.total.cases)],
                  ['Major (≥ IIIa)', fmtRate(audit.total.major)],
                  ['Wound infection', fmtRate(audit.total.woundInfection)],
                  ['Readmitted ≤30 d', fmtRate(audit.total.readmission)],
                  ['Stay mean / median', `${audit.total.stayMean ?? '—'} / ${audit.total.stayMedian ?? '—'} d`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">{k}</p>
                    <p className="text-sm font-bold text-slate-800 tabular-nums">{v}</p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-slate-500">
                      <th className="px-2 py-2 font-medium">Procedure</th>
                      <th className="px-2 py-2 font-medium text-right">n</th>
                      {GRADE_KEYS.map((g) => <th key={g} className="px-2 py-2 font-medium text-right whitespace-nowrap">{gradeLabel(g)}</th>)}
                      <th className="px-2 py-2 font-medium text-right">Major</th>
                      <th className="px-2 py-2 font-medium text-right">Wound inf.</th>
                      <th className="px-2 py-2 font-medium text-right">Readmit</th>
                      <th className="px-2 py-2 font-medium text-right">Stay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...audit.rows, audit.total].map((r, i) => (
                      <tr key={r.procedure + i} className={`border-b border-slate-50 ${i === audit.rows.length ? 'font-semibold bg-slate-50' : ''}`}>
                        <td className="px-2 py-2 text-slate-700">{r.procedure}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{r.cases}</td>
                        {GRADE_KEYS.map((g) => <td key={g} className="px-2 py-2 text-right tabular-nums text-slate-500">{r.grades[g] || ''}</td>)}
                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{fmtRate(r.major)}</td>
                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{fmtRate(r.woundInfection)}</td>
                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{fmtRate(r.readmission)}</td>
                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{r.stayMean ?? '—'} / {r.stayMedian ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400 mt-2">Rates count only cases where the item was recorded (in brackets). Stay = mean / median days. Record these in each surgery under “Clavien–Dindo” and the outcome fields.</p>
            </>
          )}
        </>
      )}
      {showPdf && <DocumentModal title="Outcome audit" fileName={`outcome-audit-${today}.pdf`} render={pdfHtml} whatsappText="Surgical outcome audit" onClose={() => setShowPdf(false)} />}
    </div>
  );
}
