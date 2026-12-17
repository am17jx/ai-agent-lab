// لغة الواجهة: عربي أو إنكليزي. كل نص مكتوب باللغتين بمكانه: tr('بالعربي', 'in English').
// اللغة تنقرا مرة وحدة أول ما تفتح الصفحة، وتغييرها يحمّل الصفحة من جديد: فالنصوص الثابتة بالملفات تشتغل عادي
import { readStored, writeStored } from './storage';

export type Lang = 'ar' | 'en';

export const LANG: Lang = readStored<Lang>('language', 'ar') === 'en' ? 'en' : 'ar';
export const DIR = LANG === 'ar' ? 'rtl' : 'ltr';

export const tr = (ar: string, en: string) => (LANG === 'ar' ? ar : en);

// السهم اللي يأشر لقدام بالقراءة: يسار بالعربي ويمين بالإنكليزي
export const FORWARD_KEY = DIR === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
export const BACK_KEY = DIR === 'rtl' ? 'ArrowRight' : 'ArrowLeft';

export function setLanguage(lang: Lang) {
  if (lang === LANG) return;
  writeStored('language', lang);
  location.reload();
}
