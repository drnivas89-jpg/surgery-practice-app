import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import LogbookTargets from './LogbookTargets';
import ImplantSearch from './ImplantSearch';
import { useAuth } from '@/lib/auth';
import { Patient, Hospital, Surgery, ClassEntry, Publication, Investigation, ProcedureCategory } from '@/lib/types';
import { formatDate, getImageUrl } from '@/lib/helpers';
import { SURGERY_CATEGORIES, categorizeSurgery as categorize, SurgeryCategory } from '@/lib/hospitalSummary';
import { Activity, Download, Filter, X, GraduationCap, BookOpen, Stethoscope, Pencil, RefreshCw, FileSpreadsheet, EyeOff } from 'lucide-react';
import { exportLogbookExcel, HpeInfo } from '@/lib/logbookExport';
import jsPDF from 'jspdf';
import { CLAVIEN_DINDO } from '@/lib/complications';
import VoiceButton from './VoiceButton';
import NoteTemplates from './NoteTemplates';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Clinical palette used throughout the exported PDF.
const NAVY: [number, number, number] = [30, 41, 59];      // #1E293B
const TEAL: [number, number, number] = [13, 148, 136];     // #0D9488
const BORDER: [number, number, number] = [226, 232, 240];  // #E2E8F0
const MUTED: [number, number, number] = [100, 116, 139];   // slate-500, for secondary text

interface LogbookRow {
  surgery: Surgery;
  patient: Patient | null;
  hospital: Hospital | null;
}

interface LoadedImage {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

// Fetches a (signed) image URL and converts it to a data URL jsPDF can
// embed directly, along with its natural dimensions for aspect-correct
// placement. Returns null on any failure so a broken image just gets
// skipped rather than aborting the whole export.
async function loadImageForPdf(url: string): Promise<LoadedImage | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const format: 'JPEG' | 'PNG' = blob.type.includes('png') ? 'PNG' : 'JPEG';
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const { width, height } = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
      img.onerror = () => resolve({ width: 1, height: 1 });
      img.src = dataUrl;
    });
    return { dataUrl, format, width, height };
  } catch {
    return null;
  }
}

// Simple, original silhouette-style vector graphic (drawn with jsPDF's own
// shape primitives, not a raster image) so it stays crisp at any size.
function drawSurgeonIllustration(doc: jsPDF, cx: number, cy: number) {
  doc.setFillColor(...BORDER);
  doc.circle(cx, cy, 95, 'F');
  doc.setFillColor(...NAVY);
  doc.lines([[40, 0], [15, 55], [-110, 0], [15, -55]], cx - 40, cy + 25, [1, 1], 'F', true);
  doc.setFillColor(...NAVY);
  doc.circle(cx, cy - 15, 38, 'F');
  doc.setFillColor(...TEAL);
  doc.ellipse(cx, cy - 40, 42, 22, 'F');
  doc.setFillColor(...TEAL);
  doc.roundedRect(cx - 27, cy - 8, 54, 28, 9, 9, 'F');
}

export default function SurgicalLogbook() {
  const { user } = useAuth();
  const [rows, setRows] = useState<LogbookRow[]>([]);
  const [investigationsByPatient, setInvestigationsByPatient] = useState<Map<string, Investigation[]>>(new Map());
  const [classes, setClasses] = useState<ClassEntry[]>([]);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [includeClasses, setIncludeClasses] = useState(false);
  const [includePublications, setIncludePublications] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [monthFilter, setMonthFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [hpeByPatient, setHpeByPatient] = useState<Map<string, HpeInfo>>(new Map());

  const [doctorName, setDoctorName] = useState('');
  const [qualifications, setQualifications] = useState('');

  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [editingCase, setEditingCase] = useState<LogbookRow | null>(null);

  const load = async () => {
    const [{ data: surgeries }, { data: patients }, { data: hospitals }, { data: cls }, { data: pubs }, { data: invs }] = await Promise.all([
      supabase.from('surgeries').select('*').order('surgery_date', { ascending: false, nullsFirst: false }),
      supabase.from('patients').select('*, hospital:hospitals(*)'),
      supabase.from('hospitals').select('*').order('name'),
      supabase.from('classes').select('*, hospital:hospitals(*)').order('class_date', { ascending: false }),
      supabase.from('publications').select('*').order('year', { ascending: false }),
      supabase.from('investigations').select('*'),
    ]);
    const { data: hpe } = await supabase.from('follow_ups').select('patient_id, report_number, findings, report_image_paths').eq('type', 'biopsy');
    setHpeByPatient(new Map((hpe || []).map((h: HpeInfo & { patient_id: string }) => [h.patient_id, h])));
    const patientMap = new Map<string, Patient>();
    (patients || []).forEach((p: Patient) => patientMap.set(p.id, p));
    const hospitalMap = new Map<string, Hospital>();
    (hospitals || []).forEach((h: Hospital) => hospitalMap.set(h.id, h));
    const built: LogbookRow[] = (surgeries || []).map((s: Surgery) => ({
      surgery: s,
      patient: patientMap.get(s.patient_id) || null,
      hospital: hospitalMap.get(patientMap.get(s.patient_id)?.hospital_id || '') || null,
    }));
    setRows(built);
    setClasses(cls || []);
    setPublications(pubs || []);

    const invByPatient = new Map<string, Investigation[]>();
    (invs || []).forEach((inv: Investigation) => {
      const list = invByPatient.get(inv.patient_id) || [];
      list.push(inv);
      invByPatient.set(inv.patient_id, list);
    });
    setInvestigationsByPatient(invByPatient);
    setLoading(false);

    const allPaths = (surgeries || []).flatMap((s: Surgery) => [
      ...(s.image_paths || []),
      ...(s.consent_image_paths || []),
    ]);
    const urlMap: Record<string, string> = {};
    for (const path of allPaths) {
      const url = await getImageUrl(path);
      if (url) urlMap[path] = url;
    }
    setImageUrls(urlMap);
  };

  useEffect(() => {
    if (!user) return;
    load();
  }, [user]);

  const availableYears = Array.from(
    new Set(
      rows
        .map((r) => r.surgery.surgery_date ? new Date(r.surgery.surgery_date).getFullYear() : null)
        .filter((y): y is number => y !== null)
    )
  ).sort((a, b) => b - a);

  const availableHospitals = Array.from(
    new Map(rows.map((r) => r.hospital ? [r.hospital.id, r.hospital] : null).filter(Boolean) as [string, Hospital][]).values()
  );

  // Exam topics used on any case, most used first — for the revision list.
  const topicCounts = new Map<string, number>();
  rows.forEach((r) => (r.surgery.topic_tags || []).forEach((t) => topicCounts.set(t, (topicCounts.get(t) || 0) + 1)));
  const availableTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const availableTypes = Array.from(
    new Set(rows.map((r) => r.surgery.surgery_type).filter(Boolean))
  ).sort();

  const filtered = rows.filter((r) => {
    if (monthFilter) {
      if (!r.surgery.surgery_date) return false;
      const m = new Date(r.surgery.surgery_date).getMonth().toString();
      if (m !== (MONTHS.indexOf(monthFilter)).toString()) return false;
    }
    if (yearFilter) {
      if (!r.surgery.surgery_date) return false;
      if (new Date(r.surgery.surgery_date).getFullYear().toString() !== yearFilter) return false;
    }
    if (hospitalFilter) {
      if (r.hospital?.id !== hospitalFilter) return false;
    }
    if (typeFilter) {
      if (r.surgery.surgery_type !== typeFilter) return false;
    }
    if (categoryFilter && categorize(r.surgery) !== categoryFilter) return false;
    if (topicFilter && !(r.surgery.topic_tags || []).some((t) => t.toLowerCase() === topicFilter.toLowerCase())) return false;
    return true;
  });

  const datedFilteredDates = filtered.filter((r) => r.surgery.surgery_date).map((r) => r.surgery.surgery_date!.substring(0, 10)).sort();
  const datedRangeLabel = datedFilteredDates.length > 0
    ? `From ${formatDate(datedFilteredDates[0])} to ${formatDate(datedFilteredDates[datedFilteredDates.length - 1])}`
    : '';

  const activeFilters: string[] = [];
  if (monthFilter) activeFilters.push(`Month: ${monthFilter}`);
  if (yearFilter) activeFilters.push(`Year: ${yearFilter}`);
  if (hospitalFilter) activeFilters.push(`Hospital: ${availableHospitals.find((h) => h.id === hospitalFilter)?.name || hospitalFilter}`);
  if (typeFilter) activeFilters.push(`Type: ${typeFilter}`);
  if (categoryFilter) activeFilters.push(`Category: ${categoryFilter}`);
  if (topicFilter) activeFilters.push(`Topic: ${topicFilter}`);

  const clearFilters = () => {
    setMonthFilter(''); setYearFilter(''); setHospitalFilter(''); setTypeFilter(''); setCategoryFilter(''); setTopicFilter('');
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const doc = new jsPDF({ unit: 'pt' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 40;
      const maxWidth = pageWidth - margin * 2;
      let y = margin;
      let page = 1;

      const addPageNumber = () => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(`Page ${page}`, pageWidth / 2, pageHeight - 20, { align: 'center' });
      };
      const newPage = () => { addPageNumber(); doc.addPage(); page++; y = margin; };

      // ---- Pre-fetch every image needed as an embeddable data URL ----
      const neededPaths = new Set<string>();
      filtered.forEach((r) => {
        (r.surgery.image_paths || []).forEach((p) => neededPaths.add(p));
        (r.surgery.consent_image_paths || []).forEach((p) => neededPaths.add(p));
      });
      const imageDataMap = new Map<string, LoadedImage>();
      for (const path of neededPaths) {
        const url = imageUrls[path];
        if (!url) continue;
        const loaded = await loadImageForPdf(url);
        if (loaded) imageDataMap.set(path, loaded);
      }

      // ---- Cover Page ----
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageWidth, pageHeight, 'F');
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(1);
      doc.rect(24, 24, pageWidth - 48, pageHeight - 48);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(34);
      doc.setTextColor(...NAVY);
      doc.text('LOGBOOK', pageWidth / 2, pageHeight * 0.22, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(13);
      doc.setTextColor(...NAVY);
      const nameLine = [doctorName.trim(), qualifications.trim()].filter(Boolean).join(', ');
      if (nameLine) doc.text(nameLine, pageWidth / 2, pageHeight * 0.22 + 34, { align: 'center' });

      const rangeText = datedRangeLabel;
      if (rangeText) {
        doc.setFontSize(11);
        doc.setTextColor(...TEAL);
        doc.text(rangeText, pageWidth / 2, pageHeight * 0.22 + 54, { align: 'center' });
      }

      drawSurgeonIllustration(doc, pageWidth / 2, pageHeight * 0.62);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(`Generated ${new Date().toLocaleDateString('en-GB')} · ${filtered.length} case${filtered.length !== 1 ? 's' : ''}`, pageWidth / 2, pageHeight - 50, { align: 'center' });

      addPageNumber();
      doc.addPage();
      page++;
      y = margin;

      // ---- Diagnosis-Based Summary ----
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(...NAVY);
      doc.text('Diagnosis Summary', margin, y);
      y += 10;
      doc.setDrawColor(...BORDER);
      doc.line(margin, y, pageWidth - margin, y);
      y += 22;

      interface DiagnosisGroup {
        diagnosis: string;
        rows: LogbookRow[];
        categoryCounts: Record<SurgeryCategory, number>;
        outcomes: string[];
      }
      const byDiagnosis = new Map<string, DiagnosisGroup>();
      for (const r of filtered) {
        const raw = (r.patient?.diagnosis || '').trim();
        const key = raw || 'Undiagnosed';
        let group = byDiagnosis.get(key);
        if (!group) {
          group = { diagnosis: key, rows: [], categoryCounts: { Major: 0, Minor: 0, Bedside: 0, Endoscopy: 0, Others: 0 }, outcomes: [] };
          byDiagnosis.set(key, group);
        }
        group.rows.push(r);
        group.categoryCounts[categorize(r.surgery)]++;
        if (r.surgery.outcome?.trim()) group.outcomes.push(r.surgery.outcome.trim());
      }
      const diagnosisGroups = Array.from(byDiagnosis.values()).sort((a, b) => b.rows.length - a.rows.length);

      // Column layout: Diagnosis | Cases | Mj | Mi | Bd | En | Ot | Outcomes
      const cols = [
        { label: 'Diagnosis', width: 130 },
        { label: 'Cases', width: 35, align: 'right' as const },
        { label: 'Mj', width: 26, align: 'right' as const },
        { label: 'Mi', width: 26, align: 'right' as const },
        { label: 'Bd', width: 26, align: 'right' as const },
        { label: 'En', width: 26, align: 'right' as const },
        { label: 'Ot', width: 26, align: 'right' as const },
        { label: 'Outcomes', width: maxWidth - (130 + 35 + 26 * 5) },
      ];
      const drawSummaryHeader = () => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.setFillColor(...NAVY);
        doc.rect(margin, y - 10, maxWidth, 16, 'F');
        let x = margin;
        for (const col of cols) {
          doc.text(col.label, col.align === 'right' ? x + col.width - 4 : x + 4, y, { align: col.align === 'right' ? 'right' : 'left' });
          x += col.width;
        }
        y += 14;
      };
      drawSummaryHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...NAVY);
      diagnosisGroups.forEach((g, i) => {
        if (y > pageHeight - margin) { newPage(); drawSummaryHeader(); }
        if (i % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 9, maxWidth, 14, 'F');
        }
        const outcomeSummary = g.outcomes.length === 0 ? '—' : g.outcomes.slice(0, 2).join('; ') + (g.outcomes.length > 2 ? ` +${g.outcomes.length - 2} more` : '');
        const cells = [
          g.diagnosis, g.rows.length, g.categoryCounts.Major, g.categoryCounts.Minor,
          g.categoryCounts.Bedside, g.categoryCounts.Endoscopy, g.categoryCounts.Others, outcomeSummary,
        ];
        let x = margin;
        cells.forEach((cell, ci) => {
          const col = cols[ci];
          const text = doc.splitTextToSize(String(cell), col.width - 6)[0] as string;
          doc.text(text, col.align === 'right' ? x + col.width - 4 : x + 4, y, { align: col.align === 'right' ? 'right' : 'left', maxWidth: col.width - 6 });
          x += col.width;
        });
        y += 14;
      });
      newPage();

      // ---- Case Pages ----
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(...NAVY);
      doc.text('Case Details', margin, y);
      y += 10;
      doc.setDrawColor(...BORDER);
      doc.line(margin, y, pageWidth - margin, y);
      y += 26;

      const sortedRows = [...filtered].sort((a, b) => (a.surgery.surgery_date || '').localeCompare(b.surgery.surgery_date || ''));

      // Sizes images to fill the available row width for however many
      // images this specific case actually has (up to maxThumb and
      // perRowMax), instead of a fixed thumbnail size regardless of
      // count — a case with 1-2 photos gets meaningfully larger images
      // rather than leaving the rest of the row blank.
      const drawImageGrid = (paths: string[], label: string, maxThumb: number, perRowMax: number) => {
        const withData = paths.map((p) => imageDataMap.get(p)).filter((d): d is LoadedImage => !!d);
        if (withData.length === 0) return;
        if (y + 16 > pageHeight - margin) newPage();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...TEAL);
        doc.text(label, margin, y);
        y += 12;
        const gap = 8;
        const perRow = Math.min(perRowMax, withData.length);
        const thumbSize = Math.min(maxThumb, Math.floor((maxWidth - (perRow - 1) * gap) / perRow));
        let col = 0;
        for (const img of withData) {
          if (col === perRow) { col = 0; y += thumbSize + gap; }
          if (y + thumbSize > pageHeight - margin) { newPage(); col = 0; }
          const x = margin + col * (thumbSize + gap);
          const ratio = img.width / img.height;
          let drawW = thumbSize, drawH = thumbSize;
          if (ratio > 1) drawH = thumbSize / ratio; else drawW = thumbSize * ratio;
          doc.setDrawColor(...BORDER);
          doc.rect(x, y, thumbSize, thumbSize);
          doc.addImage(img.dataUrl, img.format, x + (thumbSize - drawW) / 2, y + (thumbSize - drawH) / 2, drawW, drawH);
          col++;
        }
        y += thumbSize + 14;
      };

      const drawCaseHeader = (r: LogbookRow, big: boolean) => {
        const p = r.patient;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(big ? 15 : 12);
        doc.setTextColor(...NAVY);
        doc.text(p?.patient_name || 'Unknown patient', margin, y);
        const category = categorize(r.surgery);
        const badgeText = category;
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        const badgeW = doc.getTextWidth(badgeText) + 14;
        doc.setFillColor(...TEAL);
        doc.roundedRect(pageWidth - margin - badgeW, y - 11, badgeW, 15, 4, 4, 'F');
        doc.text(badgeText, pageWidth - margin - badgeW / 2, y - 1, { align: 'center' });
        y += big ? 18 : 14;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(big ? 9.5 : 8.5);
        doc.setTextColor(...MUTED);
        const idStr = p?.unique_id || '—';
        const ageStr = p?.age != null ? `${p.age}y` : '—';
        const sexStr = p?.sex || '—';
        doc.text(`ID: ${idStr}   Age/Sex: ${ageStr} / ${sexStr}   Hospital: ${r.hospital?.name || '—'}   Date: ${formatDate(r.surgery.surgery_date)}`, margin, y);
        y += big ? 14 : 11;
      };

      // Tracks whether anything has been drawn on the current page yet
      // from this loop's perspective — lets a short case be followed
      // immediately by the next one on the same page (no forced blank
      // page), while still starting each Major case cleanly and adding a
      // divider between cases that share a page.
      let sectionFresh = true;

      sortedRows.forEach((r) => {
        const category = categorize(r.surgery);
        const isMajor = category === 'Major';

        if (isMajor) {
          // Major cases always start at the top of a page (their own
          // generous layout — patient details, investigations, full
          // operative notes, larger photos — deserves a clean start) but,
          // unlike before, do NOT force a trailing blank page afterward;
          // whatever follows continues right below on the same page.
          if (!sectionFresh) newPage();
          sectionFresh = true;
          drawCaseHeader(r, true);

          if (r.patient?.diagnosis) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(...NAVY);
            doc.text('Diagnosis', margin, y);
            y += 12;
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(...MUTED);
            const wrapped = doc.splitTextToSize(r.patient.diagnosis, maxWidth) as string[];
            for (const w of wrapped) { if (y > pageHeight - margin) newPage(); doc.text(w, margin, y); y += 12; }
            y += 4;
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(...NAVY);
          doc.text('Procedure', margin, y);
          y += 12;
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(...MUTED);
          doc.text(`${r.surgery.procedure_name || '—'}   |   Anaesthesia: ${r.surgery.anaesthesia_type || '—'}   |   Role: ${r.surgery.role === 'assisted_by_me' ? 'Assisted' : 'Done by me'}`, margin, y);
          y += 18;

          const patientInvestigations = r.patient ? (investigationsByPatient.get(r.patient.id) || []) : [];
          if (patientInvestigations.length > 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(...NAVY);
            doc.text('Investigations', margin, y);
            y += 12;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(...MUTED);
            for (const inv of patientInvestigations) {
              if (y > pageHeight - margin) newPage();
              const line = `${inv.investigation_name}${inv.investigation_date ? ` (${formatDate(inv.investigation_date)})` : ''}: ${inv.value || '—'}`;
              doc.text(line, margin, y);
              y += 12;
            }
            y += 6;
          }

          if (r.surgery.procedure_notes) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(...NAVY);
            doc.text('Operative Notes', margin, y);
            y += 12;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(...MUTED);
            const wrapped = doc.splitTextToSize(r.surgery.procedure_notes, maxWidth) as string[];
            for (const w of wrapped) { if (y > pageHeight - margin) newPage(); doc.text(w, margin, y); y += 12; }
            y += 6;
          }

          drawImageGrid(r.surgery.image_paths || [], 'Intra-operative / Specimen Photos', 170, 3);
          drawImageGrid(r.surgery.consent_image_paths || [], 'Consent Page', 170, 3);
          sectionFresh = false;
        } else {
          // Minor / Bedside / Endoscopy / Others: pack as many as fit on
          // the page based on this case's estimated height, instead of a
          // fixed count — a short case no longer leaves the rest of the
          // page blank, and a page break only happens when content
          // actually wouldn't fit.
          const notesLineCount = r.surgery.procedure_notes
            ? Math.min(3, (doc.splitTextToSize(r.surgery.procedure_notes, maxWidth) as string[]).length)
            : 0;
          const hasImages = (r.surgery.image_paths || []).some((p) => imageDataMap.has(p));
          const estimatedHeight = 25 + 14 + notesLineCount * 11 + (hasImages ? 130 : 0) + 10;
          const dividerHeight = sectionFresh ? 0 : 16;
          if (y + dividerHeight + estimatedHeight > pageHeight - margin) {
            newPage();
            sectionFresh = true;
          }
          if (!sectionFresh) {
            doc.setDrawColor(...BORDER);
            doc.line(margin, y, pageWidth - margin, y);
            y += 16;
          }
          drawCaseHeader(r, false);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(...MUTED);
          doc.text(`${r.surgery.procedure_name || '—'}   |   ${r.surgery.anaesthesia_type || '—'}   |   ${r.surgery.role === 'assisted_by_me' ? 'Assisted' : 'Done by me'}`, margin, y);
          y += 14;
          if (r.surgery.procedure_notes) {
            const wrapped = (doc.splitTextToSize(r.surgery.procedure_notes, maxWidth) as string[]).slice(0, 3);
            for (const w of wrapped) { doc.text(w, margin, y); y += 11; }
          }
          drawImageGrid(r.surgery.image_paths || [], 'Photos', 100, 5);
          y += 10;
          sectionFresh = false;
        }
      });

      // ---- Classes (if included) ----
      if (includeClasses) {
        newPage();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(...NAVY);
        doc.text('Classes / Teaching', margin, y);
        y += 24;

        if (classes.length === 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          doc.setTextColor(...MUTED);
          doc.text('No classes logged.', margin, y);
          y += 16;
        } else {
          classes.forEach((c) => {
            if (y > pageHeight - margin - 60) newPage();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(...NAVY);
            doc.text(c.topic || 'Untitled class', margin, y);
            y += 14;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(...MUTED);
            doc.text(`${formatDate(c.class_date)}  |  ${c.class_type || '—'}  |  ${c.hospital?.name || '—'}  |  To: ${c.audience || '—'}`, margin, y);
            y += 18;
            doc.setDrawColor(...BORDER);
            doc.line(margin, y, pageWidth - margin, y);
            y += 14;
          });
        }
      }

      // ---- Publications (if included) ----
      if (includePublications) {
        newPage();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(...NAVY);
        doc.text('Publications', margin, y);
        y += 24;

        if (publications.length === 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          doc.setTextColor(...MUTED);
          doc.text('No publications logged.', margin, y);
          y += 16;
        } else {
          publications.forEach((p) => {
            if (y > pageHeight - margin - 60) newPage();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(...NAVY);
            doc.text(p.topic || 'Untitled', margin, y);
            y += 14;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(...MUTED);
            const when = `${p.month ? MONTHS[p.month - 1] : ''} ${p.year || ''}`.trim();
            doc.text(`${p.publication_type || '—'}  |  ${p.platform || '—'}  |  ${when || '—'}  |  ${p.author_details || '—'}`, margin, y);
            y += 18;
            doc.setDrawColor(...BORDER);
            doc.line(margin, y, pageWidth - margin, y);
            y += 14;
          });
        }
      }

      addPageNumber();

      const fileName = `logbook${activeFilters.length > 0 ? '_filtered' : ''}_${new Date().toISOString().split('T')[0]}.pdf`;
      doc.save(fileName);
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Surgical Logbook</h1>
          <p className="text-slate-500 text-sm mt-0.5">Date-wise case details of all surgeries — printable as a book with filters</p>
        </div>
        <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => exportLogbookExcel(filtered, hpeByPatient, { doctorName, qualifications })}
          disabled={filtered.length === 0}
          className="btn-secondary"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Export Excel
        </button>
        <button
          onClick={() => exportLogbookExcel(filtered, hpeByPatient, { doctorName, qualifications }, true)}
          disabled={filtered.length === 0}
          className="btn-secondary"
          title="No names, case IDs or lab numbers; age as a 10-year band and month instead of date — for thesis, audit or presentations"
        >
          <EyeOff className="w-4 h-4 text-slate-500" /> Anonymised Excel
        </button>
        <button
          onClick={handleExportPdf}
          disabled={exporting || filtered.length === 0}
          className="flex items-center gap-2 px-4 py-2 bg-sky-600 text-white rounded-lg text-sm font-medium hover:bg-sky-700 transition disabled:opacity-50"
        >
          <Download className="w-4 h-4" /> {exporting ? 'Generating...' : 'Export Logbook (PDF)'}
        </button>
        </div>
      </div>

      {/* Cover page details */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <p className="text-sm font-medium text-slate-600 mb-3">Cover Page Details (used for the PDF only, not saved)</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="log-doctor-name" className="block text-xs font-medium text-slate-500 mb-1">Doctor Name</label>
            <input id="log-doctor-name" name="doctorName" type="text" value={doctorName} onChange={(e) => setDoctorName(e.target.value)} placeholder="e.g. Dr. Jane Smith" className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
          </div>
          <div>
            <label htmlFor="log-qualifications" className="block text-xs font-medium text-slate-500 mb-1">Qualifications</label>
            <input id="log-qualifications" name="qualifications" type="text" value={qualifications} onChange={(e) => setQualifications(e.target.value)} placeholder="e.g. MS, MCh" className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
          </div>
        </div>
      </div>

      <LogbookTargets surgeries={rows.map((r) => r.surgery)} />

      <ImplantSearch rows={rows} />

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-sm font-medium text-slate-600">Filter Records</span>
          {(monthFilter || yearFilter || hospitalFilter || typeFilter || categoryFilter || topicFilter) && (
            <button onClick={clearFilters} className="ml-auto flex items-center gap-1 text-xs text-slate-400 hover:text-red-500 transition">
              <X className="w-3.5 h-3.5" /> Clear all
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="log-filter-month" className="block text-xs font-medium text-slate-500 mb-1">Month</label>
            <select id="log-filter-month" name="month" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All months</option>
              {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="log-filter-year" className="block text-xs font-medium text-slate-500 mb-1">Year</label>
            <select id="log-filter-year" name="year" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All years</option>
              {availableYears.map((y) => <option key={y} value={y.toString()}>{y}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="log-filter-hospital" className="block text-xs font-medium text-slate-500 mb-1">Hospital</label>
            <select id="log-filter-hospital" name="hospital" value={hospitalFilter} onChange={(e) => setHospitalFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All hospitals</option>
              {availableHospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="log-filter-type" className="block text-xs font-medium text-slate-500 mb-1">Surgery Type</label>
            <select id="log-filter-type" name="surgeryType" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All types</option>
              {availableTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="log-filter-category" className="block text-xs font-medium text-slate-500 mb-1">Major / Minor / Bedside</label>
            <select id="log-filter-category" name="category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All categories</option>
              {SURGERY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="log-filter-topic" className="block text-xs font-medium text-slate-500 mb-1">Exam topic</label>
            <select id="log-filter-topic" name="topic" value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500">
              <option value="">All topics</option>
              {availableTopics.map(([t, c]) => <option key={t} value={t}>{t} ({c})</option>)}
            </select>
          </div>
        </div>
        {availableTopics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <span className="text-xs text-slate-400 mr-1">Revision list:</span>
            {availableTopics.map(([t, c]) => (
              <button key={t} type="button" onClick={() => setTopicFilter(topicFilter === t ? '' : t)} className={`text-xs font-semibold rounded-full px-2.5 py-1 transition ${topicFilter === t ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'}`}>
                {t} · {c}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-4 mt-3 pt-3 border-t border-slate-100">
          <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-600">
            <input
              id="log-include-classes"
              name="includeClasses"
              type="checkbox"
              checked={includeClasses}
              onChange={(e) => setIncludeClasses(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
            />
            <GraduationCap className="w-4 h-4 text-violet-500" /> Include Classes in Logbook
          </label>
          <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-600">
            <input
              id="log-include-publications"
              name="includePublications"
              type="checkbox"
              checked={includePublications}
              onChange={(e) => setIncludePublications(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <BookOpen className="w-4 h-4 text-sky-500" /> Include Publications in Logbook
          </label>
        </div>
        {activeFilters.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-slate-100">
            {activeFilters.map((f, i) => (
              <span key={i} className="text-xs bg-sky-50 text-sky-700 px-2.5 py-1 rounded-lg font-medium">{f}</span>
            ))}
          </div>
        )}
      </div>

      {/* Live Preview — cover */}
      <div className="rounded-xl overflow-hidden border border-slate-200 shadow-sm" style={{ background: '#1E293B' }}>
        <div className="px-6 py-10 text-center">
          <p className="text-white text-3xl font-bold tracking-wide">LOGBOOK</p>
          {(doctorName.trim() || qualifications.trim()) && (
            <p className="text-slate-200 text-sm mt-2">{[doctorName.trim(), qualifications.trim()].filter(Boolean).join(', ')}</p>
          )}
          {datedRangeLabel && <p className="text-teal-300 text-xs font-medium mt-1.5">{datedRangeLabel}</p>}
          <div className="mx-auto mt-5 w-16 h-16 rounded-full bg-slate-100/10 border border-slate-400/30 flex items-center justify-center">
            <Stethoscope className="w-7 h-7 text-teal-300" />
          </div>
          <p className="text-slate-400 text-[11px] mt-4">{filtered.length} case{filtered.length !== 1 ? 's' : ''} in this view</p>
        </div>
      </div>

      {/* Results count */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="text-sm text-slate-500">
          Showing <span className="font-semibold text-slate-700">{filtered.length}</span> of {rows.length} surgeries — live preview, click <Pencil className="w-3 h-3 inline" /> to edit a case
        </p>
        <span className="text-xs text-slate-400 inline-flex items-center gap-1"><RefreshCw className="w-3 h-3" /> Edits save directly to the patient record and update this preview and the PDF export immediately</span>
      </div>

      {/* Logbook entries */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <Activity className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500 mb-1">No surgeries match the selected filters.</p>
          <p className="text-sm text-slate-400">Try clearing or adjusting the filters above.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const p = r.patient;
            return (
              <div key={r.surgery.id} className={`bg-white rounded-xl border p-4 hover:shadow-sm transition ${categorize(r.surgery) === 'Major' ? 'border-teal-200' : 'border-slate-200'}`}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex-1 min-w-[200px]">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-semibold text-slate-800">{p?.patient_name || 'Unknown patient'}</span>
                      <span className="text-xs font-mono bg-sky-50 text-sky-600 px-2 py-0.5 rounded">{p?.unique_id || '—'}</span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded bg-teal-50 text-teal-700">{categorize(r.surgery)}</span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded ${r.surgery.role === 'assisted_by_me' ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
                        {r.surgery.role === 'assisted_by_me' ? 'Assisted' : 'Done by me'}
                      </span>
                      <button
                        onClick={() => setEditingCase(r)}
                        className="ml-auto flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-sky-600 transition px-2 py-0.5 rounded hover:bg-sky-50"
                        title="Edit this case"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-500">
                      <div><span className="text-slate-400">Date:</span> {formatDate(r.surgery.surgery_date)}</div>
                      <div><span className="text-slate-400">Age/Sex:</span> {p?.age != null ? `${p.age}y` : '—'} / {p?.sex || '—'}</div>
                      <div><span className="text-slate-400">Hospital:</span> {r.hospital?.name || '—'}</div>
                      <div><span className="text-slate-400">Type:</span> {r.surgery.surgery_type || '—'}</div>
                    </div>
                    {p?.diagnosis && (
                      <p className="text-xs text-slate-500 mt-2"><span className="text-slate-400">Diagnosis:</span> {p.diagnosis}</p>
                    )}
                    <p className="text-sm font-medium text-slate-700 mt-2">{r.surgery.procedure_name || 'Untitled procedure'}</p>
                    {r.surgery.procedure_notes && (
                      <p className="text-sm text-slate-500 mt-1 whitespace-pre-wrap">{r.surgery.procedure_notes}</p>
                    )}
                  </div>
                </div>
                {(r.surgery.image_paths?.length || r.surgery.consent_image_paths?.length) ? (
                  <div className="mt-3 flex gap-3 flex-wrap">
                    {r.surgery.image_paths && r.surgery.image_paths.length > 0 && (
                      <div>
                        <p className="text-xs text-slate-400 mb-1">Surgery Images</p>
                        <div className="flex gap-2 flex-wrap">
                          {r.surgery.image_paths.map((path, i) => imageUrls[path] ? (
                            <a key={i} href={imageUrls[path]} target="_blank" rel="noopener noreferrer">
                              <img src={imageUrls[path]} alt={`Surgery ${i + 1}`} className="w-16 h-16 object-cover rounded-lg border border-slate-200 hover:opacity-80 transition" />
                            </a>
                          ) : null)}
                        </div>
                      </div>
                    )}
                    {r.surgery.consent_image_paths && r.surgery.consent_image_paths.length > 0 && (
                      <div>
                        <p className="text-xs text-slate-400 mb-1">Consent Page</p>
                        <div className="flex gap-2 flex-wrap">
                          {r.surgery.consent_image_paths.map((path, i) => imageUrls[path] ? (
                            <a key={i} href={imageUrls[path]} target="_blank" rel="noopener noreferrer">
                              <img src={imageUrls[path]} alt={`Consent ${i + 1}`} className="w-16 h-16 object-cover rounded-lg border border-emerald-200 hover:opacity-80 transition" />
                            </a>
                          ) : null)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Classes — shown when included */}
      {includeClasses && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 pt-2">
            <GraduationCap className="w-4 h-4 text-violet-500" />
            <h2 className="font-semibold text-slate-700">Classes / Teaching</h2>
          </div>
          {classes.length === 0 ? (
            <p className="text-sm text-slate-400 bg-white rounded-xl border border-slate-200 p-4 text-center">No classes logged yet.</p>
          ) : (
            classes.map((c) => (
              <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="font-semibold text-slate-800">{c.topic || 'Untitled class'}</span>
                  {c.class_type && <span className="text-xs font-medium px-2 py-0.5 rounded bg-violet-50 text-violet-600">{c.class_type}</span>}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-slate-500">
                  <div><span className="text-slate-400">Date:</span> {formatDate(c.class_date)}</div>
                  <div><span className="text-slate-400">Hospital:</span> {c.hospital?.name || '—'}</div>
                  <div><span className="text-slate-400">Audience:</span> {c.audience || '—'}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Publications — shown when included */}
      {includePublications && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 pt-2">
            <BookOpen className="w-4 h-4 text-sky-500" />
            <h2 className="font-semibold text-slate-700">Publications</h2>
          </div>
          {publications.length === 0 ? (
            <p className="text-sm text-slate-400 bg-white rounded-xl border border-slate-200 p-4 text-center">No publications logged yet.</p>
          ) : (
            publications.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="font-semibold text-slate-800">{p.topic || 'Untitled'}</span>
                  {p.publication_type && <span className="text-xs font-medium px-2 py-0.5 rounded bg-sky-50 text-sky-600">{p.publication_type}</span>}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-slate-500">
                  <div><span className="text-slate-400">Authors:</span> {p.author_details || '—'}</div>
                  <div><span className="text-slate-400">Platform:</span> {p.platform || '—'}</div>
                  <div><span className="text-slate-400">When:</span> {p.month ? MONTHS[p.month - 1] : ''} {p.year || '—'}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {editingCase && (
        <LogbookCaseEditor
          row={editingCase}
          onClose={() => setEditingCase(null)}
          onSaved={() => { setEditingCase(null); load(); }}
        />
      )}
    </div>
  );
}

// Inline case editor opened from the live preview — saves straight to the
// same `surgeries` row (and the linked patient's `diagnosis`) that the
// Patient Details page and the PDF export both read from, so an edit here
// is immediately visible everywhere else too (no separate copy of the data).
function LogbookCaseEditor({ row, onClose, onSaved }: { row: LogbookRow; onClose: () => void; onSaved: () => void }) {
  const { surgery, patient } = row;
  const [procName, setProcName] = useState(surgery.procedure_name || '');
  const [procedureCategory, setProcedureCategory] = useState<ProcedureCategory | ''>(surgery.procedure_category || '');
  const [anaesthesia, setAnaesthesia] = useState(surgery.anaesthesia_type || '');
  const [procNotes, setProcNotes] = useState(surgery.procedure_notes || '');
  const [outcome, setOutcome] = useState(surgery.outcome || '');
  const [clavien, setClavien] = useState(surgery.clavien_dindo || '');
  const [error, setError] = useState<string | null>(null);
  const [surgeryDate, setSurgeryDate] = useState(surgery.surgery_date ? surgery.surgery_date.substring(0, 10) : '');
  const [diagnosis, setDiagnosis] = useState(patient?.diagnosis || '');
  const [saving, setSaving] = useState(false);
  // Major is reserved for IP and surgical-case entries; OP/Opinion are day-care only.
  const dayCareOnly = patient?.patient_type === 'op' || patient?.patient_type === 'opinion';
  const categoryOptions = dayCareOnly ? SURGERY_CATEGORIES.filter((c) => c !== 'Major') : SURGERY_CATEGORIES;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const { error: saveErr } = await supabase.from('surgeries').update({
      procedure_name: procName,
      procedure_category: procedureCategory || null,
      anaesthesia_type: anaesthesia,
      procedure_notes: procNotes,
      outcome: outcome || null,
      surgery_date: surgeryDate || null,
      // Only send the column when the database has it (row loaded with *).
      ...('clavien_dindo' in surgery || clavien ? { clavien_dindo: clavien || null } : {}),
    }).eq('id', surgery.id);
    if (saveErr) {
      setSaving(false);
      setError(saveErr.message.includes('clavien_dindo') ? 'Complication grade needs the latest database update — clear the grade or run the 20261118 migration.' : saveErr.message);
      return;
    }
    if (patient) {
      await supabase.from('patients').update({ diagnosis }).eq('id', patient.id);
    }
    setSaving(false);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Edit Case</h2>
            <p className="text-xs text-slate-400">{patient?.patient_name || 'Unknown patient'} ({patient?.unique_id || '—'})</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1.5">Procedure Name</label>
            <input type="text" value={procName} onChange={(e) => setProcName(e.target.value)} className="form-input" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Classification</label>
              <select value={procedureCategory} onChange={(e) => setProcedureCategory(e.target.value as ProcedureCategory | '')} className="form-input bg-white">
                <option value="">Select...</option>
                {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Anaesthesia</label>
              <input type="text" value={anaesthesia} onChange={(e) => setAnaesthesia(e.target.value)} className="form-input" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1.5">Surgery Date</label>
            <input type="date" value={surgeryDate} onChange={(e) => setSurgeryDate(e.target.value)} className="form-input" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1.5">Diagnosis <span className="text-slate-400 font-normal">(saved on the patient record)</span></label>
            <input type="text" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className="form-input" placeholder="e.g. Right inguinal hernia" />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="block text-sm font-medium text-slate-600">Procedure Notes / Intra-op Findings</label>
              <span className="flex flex-wrap items-center gap-1">
                <VoiceButton onText={(t) => setProcNotes((p) => (p.trim() ? `${p.trimEnd()} ${t}` : t))} />
                <NoteTemplates procedureName={procName} notes={procNotes} onInsert={(c) => setProcNotes((p) => (p.trim() ? `${p.trimEnd()}

${c}` : c))} />
              </span>
            </div>
            <textarea value={procNotes} onChange={(e) => setProcNotes(e.target.value)} rows={5} className="form-input resize-none" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1.5">Clinical Outcome</label>
            <textarea value={outcome} onChange={(e) => setOutcome(e.target.value)} rows={2} className="form-input resize-none" placeholder="e.g. Uneventful recovery, Wound infection, Readmitted..." />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1.5">Complication grade (Clavien–Dindo)</label>
            <select value={clavien} onChange={(e) => setClavien(e.target.value)} className="form-input bg-white">
              <option value="">Not recorded yet</option>
              {CLAVIEN_DINDO.map((c) => <option key={c.value} value={c.value}>{c.label}{c.value !== 'none' ? ` — ${c.hint}` : ''}</option>)}
            </select>
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button type="submit" disabled={saving} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition disabled:opacity-60">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>
      </div>
    </div>
  );
}
