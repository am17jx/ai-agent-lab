// أرقام وأوقات وأحجام للعرض. الأرقام لاتينية بكل مكان (مثل أرقام الأسطر)، وأسماء الأشهر عراقية أو إنكليزية
import { LANG, tr } from './lang';

export const LOCALE = tr('ar-IQ-u-nu-latn', 'en-US');

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
// عدد الأيام بالتقويم، مو بالساعات: شي صار البارحة بالليل هو «أمس» حتى لو قبل ساعتين
const daysBetween = (from: number, to: number) => Math.round((startOfDay(to) - startOfDay(from)) / DAY);

export function ago(ms: number, now = Date.now()): string {
  const diff = now - ms;
  if (diff < MINUTE) return tr('هسه', 'now');
  if (diff < HOUR) return tr(`قبل ${Math.floor(diff / MINUTE)} د`, `${Math.floor(diff / MINUTE)}m ago`);
  const days = daysBetween(ms, now);
  if (days === 0) return tr(`قبل ${Math.floor(diff / HOUR)} س`, `${Math.floor(diff / HOUR)}h ago`);
  if (days === 1) return tr('أمس', 'yesterday');
  if (days < 7) return tr(`قبل ${days} أيام`, `${days} days ago`);
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return new Date(ms).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', ...(!sameYear && { year: 'numeric' }) });
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
export const fullTime = (ms: number) => new Date(ms).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

// متى يرجع حد الاستخدام: الساعة إذا اليوم، وإلا اليوم والساعة
export function resetTime(ms: number, now = Date.now()): string {
  const days = daysBetween(now, ms);
  if (days <= 0) return clock(ms);
  if (days === 1) return tr(`باجر ${clock(ms)}`, `tomorrow ${clock(ms)}`);
  return `${new Date(ms).toLocaleDateString(LOCALE, { weekday: 'long' })} ${clock(ms)}`;
}

export function dayGroup(ms: number, now = Date.now()): string {
  const days = daysBetween(ms, now);
  if (days <= 0) return tr('اليوم', 'Today');
  if (days === 1) return tr('أمس', 'Yesterday');
  if (days < 7) return tr('آخر 7 أيام', 'Last 7 days');
  if (days < 30) return tr('آخر 30 يوم', 'Last 30 days');
  return tr('أقدم', 'Older');
}

const HOURS = tr(' س', 'h');
const MINUTES = tr(' د', 'm');
const SECONDS = tr(' ث', 's');

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}${tr(' ملّي ثانية', 'ms')}`;
  const seconds = ms / 1000;
  if (seconds < 10) return `${seconds.toFixed(1).replace(/\.0$/, '')}${SECONDS}`;
  if (seconds < 60) return `${Math.round(seconds)}${SECONDS}`;
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours}${HOURS} ${minutes}${MINUTES}`;
  return total % 60 ? `${minutes}${MINUTES} ${total % 60}${SECONDS}` : `${minutes}${MINUTES}`;
}

export function tokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

// العدد مع المعدود: ملف واحد، ملفين، 3 ملفات، 11 ملف. وبالإنكليزي: 1 file، 2 files
export type Noun = readonly [one: string, two: string, many: string, en: readonly [one: string, many: string], feminine?: boolean];
export function count(n: number, [one, two, many, en, feminine]: Noun): string {
  if (LANG === 'en') return `${n} ${en[n === 1 ? 0 : 1]}`;
  if (n === 1) return `${one} ${feminine ? 'وحدة' : 'واحد'}`;
  if (n === 2) return two;
  return n >= 3 && n <= 10 ? `${n} ${many}` : `${n} ${one}`;
}

export const NOUNS = {
  file: ['ملف', 'ملفين', 'ملفات', ['file', 'files']],
  line: ['سطر', 'سطرين', 'أسطر', ['line', 'lines']],
  result: ['نتيجة', 'نتيجتين', 'نتائج', ['result', 'results'], true],
  step: ['خطوة', 'خطوتين', 'خطوات', ['step', 'steps'], true],
  task: ['مهمة', 'مهمتين', 'مهام', ['task', 'tasks'], true],
  member: ['عضو', 'عضوين', 'أعضاء', ['member', 'members']],
  chat: ['محادثة', 'محادثتين', 'محادثات', ['chat', 'chats'], true],
  search: ['بحث', 'بحثين', 'بحوث', ['search', 'searches']],
  image: ['صورة', 'صورتين', 'صور', ['image', 'images'], true],
  rule: ['موافقة', 'موافقتين', 'موافقات', ['approval', 'approvals'], true],
  decision: ['قرار', 'قرارين', 'قرارات', ['decision', 'decisions']],
  issue: ['مشكلة', 'مشكلتين', 'مشاكل', ['issue', 'issues'], true],
  check: ['فحص', 'فحصين', 'فحوصات', ['check', 'checks']],
  command: ['أمر', 'أمرين', 'أوامر', ['command', 'commands']],
  session: ['جلسة', 'جلستين', 'جلسات', ['session', 'sessions'], true],
  note: ['ملاحظة', 'ملاحظتين', 'ملاحظات', ['note', 'notes'], true],
  staff: ['موظف', 'موظفين', 'موظفين', ['specialist', 'specialists']],
  report: ['تقرير', 'تقريرين', 'تقارير', ['report', 'reports']],
  skill: ['مهارة', 'مهارتين', 'مهارات', ['skill', 'skills'], true],
} as const satisfies Record<string, Noun>;
