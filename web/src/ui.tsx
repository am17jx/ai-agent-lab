import type { ReactNode } from 'react';
import { AgentBot, type BotState } from './AgentBot';

// عناصر صغيرة تستخدمها كل الشاشات

// كل حالة: لون، ومعه رمز وكلمة (اللون وحده ما يكفي)
const STATUS: Record<string, { symbol: string; label: string; className: string }> = {
  running: { symbol: '●', label: 'يشتغل', className: 'bg-cerulean/20 text-sky-light' },
  waiting_approval: { symbol: '◆', label: 'بانتظار موافقة', className: 'bg-neon-rose/15 text-rose-light' },
  completed: { symbol: '✓', label: 'اكتمل', className: 'bg-sky/10 text-sky' },
  succeeded: { symbol: '✓', label: 'نجحت', className: 'bg-sky/10 text-sky' },
  rejected: { symbol: '−', label: 'مرفوض', className: 'bg-line text-ink-muted' },
  failed: { symbol: '✕', label: 'فشل', className: 'bg-danger/15 text-danger' },
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS[status] ?? { symbol: '', label: status, className: 'bg-line text-ink-muted' };
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-[11px] py-1 text-xs ${style.className}`}>
      <span aria-hidden className={status === 'running' ? 'animate-pulse' : undefined}>{style.symbol}</span>
      {style.label}
    </span>
  );
}

export function ErrorMessage({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
      {message}
    </p>
  );
}

// عنوان الشاشة، وتحته سطر يشرحها
export function ScreenTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h1 className="mb-1.5 text-[26px] font-semibold">{title}</h1>
      {children && <p className="text-sm text-ink-subtle">{children}</p>}
    </div>
  );
}

// ما في شي يتعرض بعد، والنواة فوق الرسالة بالحالة المناسبة
export function EmptyState({ bot = 'idle', children }: { bot?: BotState; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-line-strong p-10 text-center text-sm text-ink-subtle">
      <AgentBot state={bot} size={88} />
      <p>{children}</p>
    </div>
  );
}

// مقاسات موحّدة: البطاقة 20px، والعنصر داخلها 14px، والأزرار والحقول 12px، والشارات دائرية.
// الوردي بس للزر الرئيسي ولكل شي ينتظر قرار، والاختيار (مثل الشاشة الحالية) أزرق
const cardShape = 'rounded-[20px] border p-6';
export const card = `${cardShape} border-line bg-card`;
export const roseCard = `${cardShape} border-neon-rose bg-rose-night`;
export const item = 'rounded-[14px] border bg-raised px-4 py-3.5'; // لون الحدود يضيفه اللي يستخدمه
export const cardTitle = 'text-lg font-semibold';

// زر يختار شي من مجموعة: القائمة الجانبية واختيار الـ workflow
export const choice = (active: boolean) =>
  `rounded-xl border px-3.5 py-[11px] text-sm transition-colors ${
    active ? 'border-sky-deep bg-cerulean/15 text-white' : 'border-transparent text-ink-muted hover:text-ink'
  }`;

// الزر الرئيسي: وردي بنص أسود
export const primaryButton =
  'rounded-xl bg-linear-to-r from-neon-rose to-rose-soft px-[22px] py-3 text-sm font-semibold text-jet transition enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';

// زر ثانوي بحدود زرقاء
export const secondaryButton =
  'rounded-xl border border-cerulean px-[22px] py-3 text-sm text-ink transition-colors enabled:hover:bg-cerulean/15 disabled:cursor-not-allowed disabled:opacity-40';

// زر هادي (مثل رفض)
export const quietButton =
  'rounded-xl border border-line-bold px-[22px] py-3 text-sm text-ink transition-colors enabled:hover:border-ink-subtle disabled:cursor-not-allowed disabled:opacity-40';

// زر حذف: حدود وكلمة حمراء
export const dangerButton =
  'rounded-xl border border-danger/40 px-[22px] py-3 text-sm text-danger transition-colors enabled:hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-40';

export const linkButton = 'text-[13px] text-sky transition-colors hover:text-sky-light';

// حقل نموذج: input و textarea و select
export const field =
  'w-full rounded-xl border border-line-strong bg-jet px-3 py-2.5 text-sm leading-7 text-ink transition-colors placeholder:text-ink-subtle focus:border-sky focus:outline-none disabled:opacity-60';

export const labelText = 'block text-[13px] text-ink-muted';

// أزرار النماذج الصغيرة: ✕ و ↑↓، و «+ حقل» بحدود متقطعة
export const iconButton =
  'flex size-9 items-center justify-center rounded-xl border border-line-strong bg-raised text-sm text-ink-muted transition-colors enabled:hover:text-ink disabled:opacity-30';
export const dashedButton = 'rounded-xl border border-dashed px-3.5 py-2 text-[13px] transition-colors';

// قسم بنموذج (بناء الـ workflow ونموذج الـ Agent): بطاقة بعنوان وسطر يشرحها
export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className={`${card} flex flex-col gap-4`}>
      <div>
        <h2 className={cardTitle}>{title}</h2>
        {note && <p className="mt-1 text-sm text-ink-subtle">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function TextField({ label, hint, value, onChange, ltr = false, small = false, disabled = false }: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  ltr?: boolean; // الـ id وأسماء الحقول إنجليزية
  small?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className={`space-y-1.5 ${labelText} ${small ? 'flex-[1_1_140px]' : 'block'}`}>
      <span>{label}</span>
      <input
        type="text"
        dir={ltr ? 'ltr' : 'auto'}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} ${ltr ? 'font-mono' : ''}`}
      />
      {hint && <span className="block text-xs text-ink-subtle">{hint}</span>}
    </label>
  );
}

// كود (مثل مخرج الـ developer): monospace ومن اليسار لليمين. يُعرض كنص فقط، والمنصة ما تنفّذه
export function CodeBlock({ code }: { code: string }) {
  return (
    <pre dir="ltr" className="overflow-x-auto rounded-xl border border-line bg-jet p-4 font-mono text-[13px] leading-[1.7] text-ink">
      <code>{code}</code>
    </pre>
  );
}

// قيم مدخلات ومخرجات: الحقل اللي اسمه code كود، والباقي نص (dir="auto": اتجاهه حسب أول حرف)
export function FieldValue({ name, value }: { name: string; value: unknown }) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  if (name === 'code') return <CodeBlock code={text} />;
  // سطر واحد (رقم، أو رابط، أو جملة): تحت عنوانه من اليمين، و bdi يخلي اتجاهه صح من داخل.
  // أكثر من سطر (مثل كود بـ context): dir="auto" حتى الكود يبقى من اليسار
  if (!text.includes('\n')) return <p className="whitespace-pre-wrap break-words text-sm leading-7 text-ink"><bdi>{text}</bdi></p>;
  return <p dir="auto" className="whitespace-pre-wrap break-words text-sm leading-7 text-ink">{text}</p>;
}

// شريط skeleton بلمعة، بدل نص "جاري التحميل"
export function Skeleton({ className }: { className: string }) {
  return (
    <div
      aria-hidden
      className={`animate-shimmer bg-linear-to-r from-line via-line-strong to-line bg-size-[300%_100%] ${className}`}
    />
  );
}

// للقارئ الصوتي: الـ skeleton مخفي عنه، فهذا يقول إن الصفحة تتحمّل
export const LoadingLabel = () => <span className="sr-only">جاري التحميل</span>;

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' });

export function formatDuration(startedAt: string, finishedAt: string | null) {
  if (!finishedAt) return '—';
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  return ms < 1000 ? `${ms} ملّي ثانية` : `${(ms / 1000).toFixed(1)} ثانية`;
}
