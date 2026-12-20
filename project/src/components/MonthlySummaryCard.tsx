import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { monthlySummaryText } from '@/lib/monthlySummary';
import type { HospitalSummary } from '@/lib/hospitalSummary';
import { scheduleMonthlySummaryReminder } from '@/lib/native';

const KEY = 'monthlySummaryDismissed';

// First week of each month: last month's numbers, one tap to send to your own WhatsApp.
export default function MonthlySummaryCard({ month, monthLabel, rows }: { month: string; monthLabel: string; rows: HospitalSummary[] }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === month; } catch { return false; } });
  const text = useMemo(() => monthlySummaryText(monthLabel, rows), [monthLabel, rows]);
  useEffect(() => { scheduleMonthlySummaryReminder(); }, []);
  if (hidden) return null;

  const send = () => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  const hide = () => { try { localStorage.setItem(KEY, month); } catch { /* storage unavailable */ } setHidden(true); };
  const t = rows.reduce((a, h) => ({ cases: a.cases + h.surgeriesCount, op: a.op + h.opCount, revenue: a.revenue + h.revenue }), { cases: 0, op: 0, revenue: 0 });

  return (
    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 p-4">
      <div className="flex items-start gap-3">
        <MessageCircle className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-emerald-900">{monthLabel} summary is ready</p>
          <p className="text-xs text-emerald-800/80 mt-0.5">{t.cases} procedures · {t.op} OP · ₹{Math.round(t.revenue).toLocaleString('en-IN')} revenue</p>
          <button onClick={send} className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
            <MessageCircle className="w-3.5 h-3.5" /> Send to my WhatsApp
          </button>
          <p className="text-[11px] text-emerald-800/60 mt-1.5">Choose your own chat (“You”) in WhatsApp. Nothing is sent to patients.</p>
        </div>
        <button onClick={hide} className="p-1 -m-1 rounded-md text-emerald-700/60 hover:text-emerald-800" aria-label="Hide for this month"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
