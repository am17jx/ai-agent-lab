// أرقام رسم الصرف اليومي
import { LOCALE } from './format';

// أقرب رقم مدوّر فوق القيمة، حتى خط المقياس ينقري: 37K ← 40K
export function niceMax(value: number): number {
  if (value <= 0) return 1000;
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 4, 5, 8, 10].map((n) => n * unit).find((n) => n >= value)!;
}

// 2026-12-16 بتوقيت الجهاز، مو UTC: وإلا اليوم يطلع ناقص واحد
export function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const dayName = (day: string) => dateOf(day).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
export const dayShort = (day: string) => `${dateOf(day).getDate()}/${dateOf(day).getMonth() + 1}`; // أرقام بس: أسماء الأشهر تتراكب على الموبايل

// أي أيام ينكتب اسمها تحت الرسم: الأخير دائمًا، وقبله بمسافات متساوية
export function labelled(count: number, most = 6): Set<number> {
  const step = Math.max(1, Math.ceil(count / most));
  const out = new Set<number>();
  for (let i = count - 1; i >= 0; i -= step) out.add(i);
  return out;
}
