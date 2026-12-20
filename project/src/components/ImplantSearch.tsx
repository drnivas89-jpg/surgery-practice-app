import { useMemo, useState } from 'react';
import { Search, Wrench } from 'lucide-react';
import type { Hospital, Patient, Surgery } from '@/lib/types';
import { formatDate } from '@/lib/helpers';

interface Row { surgery: Surgery; patient: Patient | null; hospital: Hospital | null }

// Product recall: find every patient who received an implant by brand,
// batch / lot number or any word in the implants field.
export default function ImplantSearch({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return rows.filter(({ surgery: s }) =>
      [s.implants, s.implant_brand, s.implant_size, s.implant_batch].some((v) => (v || '').toLowerCase().includes(t)));
  }, [rows, q]);
  const withImplants = rows.filter(({ surgery: s }) => (s.implants || '').trim()).length;
  if (withImplants === 0) return null;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <p className="text-sm font-medium text-slate-600 flex items-center gap-1.5 mb-3"><Wrench className="w-4 h-4 text-slate-400" /> Implant search <span className="text-xs text-slate-400 font-normal">· {withImplants} case{withImplants === 1 ? '' : 's'} with implants</span></p>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input aria-label="Search implants" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brand, batch / lot number or implant…" className="form-input pl-9 py-2 text-sm" />
      </div>
      {q.trim().length >= 2 && (
        hits.length === 0 ? <p className="text-xs text-slate-400 mt-2">No matching implants.</p> : (
          <ul className="mt-2 divide-y divide-slate-100">
            {hits.map(({ surgery: s, patient: p, hospital: h }) => (
              <li key={s.id} className="py-2 text-sm">
                <p className="font-medium text-slate-700">{p?.patient_name || 'Unknown'}{p?.mobile_number ? <span className="font-normal text-slate-500"> · {p.mobile_number}</span> : null}</p>
                <p className="text-xs text-slate-500">{s.procedure_name} · {s.surgery_date ? formatDate(s.surgery_date) : 'no date'}{h ? ` · ${h.name}` : ''}</p>
                <p className="text-xs text-slate-400">{[s.implants, s.implant_brand, s.implant_size, s.implant_batch && `batch ${s.implant_batch}`].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
