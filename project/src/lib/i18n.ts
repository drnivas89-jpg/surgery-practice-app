import { useEffect, useState } from 'react';

// Menu language: English or Tamil (menus, main buttons). What the doctor
// types is never translated.

export type Lang = 'en' | 'ta';
const KEY = 'uiLang';
const EVENT = 'ui-lang-changed';

const TA: Record<string, string> = {
  // menu
  Dashboard: 'முகப்பு', 'Surgical Cases': 'அறுவை சிகிச்சை நோயாளிகள்', Hospitals: 'மருத்துவமனைகள்',
  'Planned Surgeries': 'திட்டமிட்ட அறுவை சிகிச்சைகள்', 'Surgical Logbook': 'அறுவை சிகிச்சை பதிவேடு',
  'Case Photos': 'நோயாளி புகைப்படங்கள்', 'Consent Proformas': 'ஒப்புதல் படிவங்கள்', Revenue: 'வருமானம்',
  Reports: 'அறிக்கைகள்', 'COL Dashboard': 'COL விடுப்பு', Publications: 'வெளியீடுகள்', Sharing: 'பகிர்வு',
  Overview: 'கண்ணோட்டம்', Clinical: 'மருத்துவம்', Practice: 'பணி', Collaboration: 'கூட்டுப்பணி',
  // actions
  'Search…': 'தேடு…', Search: 'தேடு', 'Backup data': 'தரவு காப்பு', 'Recycle bin': 'குப்பைத் தொட்டி',
  'Change Password': 'கடவுச்சொல் மாற்று', 'Sign Out': 'வெளியேறு', Collapse: 'சுருக்கு', 'AI assistant': 'AI உதவியாளர்',
  Speak: 'பேசு', More: 'மேலும்', Home: 'முகப்பு', Photos: 'புகைப்படங்கள்', Language: 'மொழி',
  'Log the day': 'இன்றைய பதிவு', 'New patient': 'புதிய நோயாளி', Theme: 'தோற்றம்',
};

export function readLang(): Lang {
  try { return localStorage.getItem(KEY) === 'ta' ? 'ta' : 'en'; } catch { return 'en'; }
}
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(EVENT));
}
export const translate = (lang: Lang, s: string) => (lang === 'ta' ? TA[s] || s : s);

/** t('Hospitals') → 'மருத்துவமனைகள்' when Tamil is chosen. */
export function useT() {
  const [lang, setL] = useState<Lang>(readLang);
  useEffect(() => {
    const sync = () => setL(readLang());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return { lang, t: (s: string) => translate(lang, s) };
}
