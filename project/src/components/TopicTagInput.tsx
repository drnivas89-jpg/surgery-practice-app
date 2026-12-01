import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { EXAM_TOPICS, normaliseTag, suggestTopics } from '@/lib/topics';

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  /** Procedure name / diagnosis — used to suggest topics. */
  hintText?: (string | null | undefined)[];
}

// Exam topic tags for a case: tap a suggestion to add it, × to remove,
// or pick / type any other topic.
export default function TopicTagInput({ value, onChange, hintText = [] }: Props) {
  const [custom, setCustom] = useState('');
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());
  const add = (t: string) => { const n = normaliseTag(t); if (n && !has(n)) onChange([...value, n]); };
  const remove = (t: string) => onChange(value.filter((v) => v !== t));
  const suggestions = suggestTopics(...hintText).filter((t) => !has(t));

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-700 text-xs font-semibold pl-2.5 pr-1 py-1">
            {t}
            <button type="button" onClick={() => remove(t)} className="rounded-full p-0.5 hover:bg-indigo-200" aria-label={`Remove ${t}`}><X className="w-3 h-3" /></button>
          </span>
        ))}
        {suggestions.map((t) => (
          <button key={t} type="button" onClick={() => add(t)} className="inline-flex items-center gap-1 rounded-full border border-dashed border-indigo-300 text-indigo-600 text-xs font-medium px-2.5 py-1 hover:bg-indigo-50" title="Suggested — tap to add">
            <Plus className="w-3 h-3" /> {t}
          </button>
        ))}
      </div>
      <div className="flex gap-2 mt-2">
        <select value="" onChange={(e) => { if (e.target.value) add(e.target.value); }} className="form-input text-sm flex-1" aria-label="Add exam topic">
          <option value="">Add a topic…</option>
          {EXAM_TOPICS.filter((t) => !has(t)).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(custom); setCustom(''); } }}
          placeholder="Other topic"
          className="form-input text-sm flex-1"
          aria-label="Other topic"
        />
        <button type="button" onClick={() => { add(custom); setCustom(''); }} disabled={!custom.trim()} className="btn-secondary py-1.5 text-sm">Add</button>
      </div>
    </div>
  );
}
