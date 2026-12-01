// Exam topic tags for surgical cases, so the Logbook can be filtered into a
// revision list (e.g. every thyroid case). Suggestions come from words in
// the procedure name and diagnosis; the doctor can add or remove any tag.

export const EXAM_TOPICS = [
  'Breast', 'Thyroid', 'Parathyroid & adrenal', 'Hernia', 'Hepatobiliary', 'Pancreas', 'Upper GI', 'Small bowel',
  'Colorectal', 'Anorectal', 'Appendix', 'Spleen', 'Vascular', 'Varicose veins', 'Trauma', 'Head & neck',
  'Salivary glands', 'Skin & soft tissue', 'Plastic & burns', 'Urology', 'Paediatric surgery', 'Thoracic',
  'Laparoscopy', 'Endoscopy', 'Surgical oncology', 'Diabetic foot', 'Amputation',
] as const;

const RULES: [RegExp, string][] = [
  [/breast|mastectomy|fibroadenoma|lumpectomy|\bmrm\b|gynaecomastia|gynecomastia|nipple/i, 'Breast'],
  [/thyroid|goit|thyroidectomy|hemithyroid/i, 'Thyroid'],
  [/parathyroid|adrenal/i, 'Parathyroid & adrenal'],
  [/hernia|hernioplasty|herniorrhaphy|\btep\b|\btapp\b|lichtenstein|incisional|umbilical|epigastric/i, 'Hernia'],
  [/chole|gall ?bladder|gallstone|cbd|biliary|liver|hepat|hydatid|ercp/i, 'Hepatobiliary'],
  [/pancrea|whipple/i, 'Pancreas'],
  [/gastr|stomach|duoden|peptic|oesophag|esophag|fundoplication|perforation/i, 'Upper GI'],
  [/jejun|ileum|ileal|small bowel|intestinal obstruction|adhesiolysis|meckel/i, 'Small bowel'],
  [/colon|colect|rectal|rectum|sigmoid|hemicolect|stoma|colostomy|ileostomy|anterior resection|apr\b/i, 'Colorectal'],
  [/fistula|fissure|haemorrhoid|hemorrhoid|piles|pilonidal|perianal|ischiorectal|sphincter/i, 'Anorectal'],
  [/append/i, 'Appendix'],
  [/splen/i, 'Spleen'],
  [/varicose|varicosity|\bgsv\b|evla|rfa|sclerotherapy/i, 'Varicose veins'],
  [/vascular|artery|arterial|aneurysm|av fistula|embolectomy|bypass graft/i, 'Vascular'],
  [/trauma|injury|laparotomy for|polytrauma|stab|gunshot|road traffic/i, 'Trauma'],
  [/parotid|submandibular|salivary/i, 'Salivary glands'],
  [/neck|lymph node|cervical node|thyroglossal|branchial|tongue|oral|cheek/i, 'Head & neck'],
  [/lipoma|sebaceous|epidermoid|dermoid|\bcyst\b|abscess|(?<!peptic |duodenal |gastric )ulcer|debridement|skin graft|\bssg\b|wide local excision|\bi ?& ?d\b|incision and drainage/i, 'Skin & soft tissue'],
  [/burn|flap|graft/i, 'Plastic & burns'],
  [/hydrocele|circumcision|orchid|testi|scrot|kidney|renal|ureter|bladder|prostat|urethr|cystoscopy|varicocele|vasectomy/i, 'Urology'],
  [/paediatric|pediatric|child|infant|neonat|intussusception|pyloromyotomy/i, 'Paediatric surgery'],
  [/thorac|chest|lung|pleura|empyema|icd\b|intercostal/i, 'Thoracic'],
  [/lap\b|lap\.|laparoscop/i, 'Laparoscopy'],
  [/endoscop|gastroscop|colonoscop|ogd|sigmoidoscop|banding|ercp/i, 'Endoscopy'],
  [/carcinoma|cancer|malignan|tumou?r|ca\b|sarcoma|melanoma|lymphoma|metasta/i, 'Surgical oncology'],
  [/diabetic foot|wet gangrene|cellulitis foot/i, 'Diabetic foot'],
  [/amputation|disarticulation|bka\b|aka\b|ray amputation/i, 'Amputation'],
];

/** Topics suggested from the procedure name and diagnosis (no duplicates, list order). */
export function suggestTopics(...texts: (string | null | undefined)[]): string[] {
  const text = texts.filter(Boolean).join(' ');
  if (!text.trim()) return [];
  const found = new Set(RULES.filter(([re]) => re.test(text)).map(([, t]) => t));
  return EXAM_TOPICS.filter((t) => found.has(t));
}

export const normaliseTag = (t: string) => t.trim().replace(/\s+/g, ' ');
