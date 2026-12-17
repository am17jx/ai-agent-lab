// عناصر صغيرة مشتركة بالاستوديو: النواة، والقوائم المنبثقة، والنوافذ، والتنبيهات السريعة
import { ArrowDown, Check, Copy, X } from 'lucide-react';
import {
  useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type FormEvent, type KeyboardEvent, type ReactNode,
} from 'react';
import { errorText } from './client';
import { dirOf, lineDirs } from './direction';
import { tr } from './lang';
import type { ChatStatus, MemberStatus, TeamSummary } from './types';

// ---- أزرار ----
const base = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40';
export const buttons = {
  primary: `${base} bg-linear-to-b from-rose-soft to-neon-rose px-4 py-2 font-semibold text-jet shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_8px_22px_-12px_var(--color-neon-rose)] enabled:hover:brightness-108`,
  solid: `${base} border border-cerulean/60 bg-cerulean/30 px-4 py-2 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] enabled:hover:bg-cerulean/45`,
  outline: `${base} border border-line-bold px-4 py-2 text-ink enabled:hover:border-ink-subtle enabled:hover:bg-raised`,
  ghost: `${base} px-3 py-2 text-ink-muted enabled:hover:bg-raised enabled:hover:text-ink`,
  danger: `${base} border border-danger/40 px-4 py-2 text-danger enabled:hover:bg-danger/10`,
};

export const textInput = 'w-full rounded-xl border border-line-strong bg-jet px-3.5 py-2 text-sm leading-6 text-ink placeholder:text-ink-subtle focus:border-sky focus:outline-none';

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; small?: boolean };
export function IconButton({ label, active, small, className = '', children, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`flex shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${small ? 'size-7' : 'size-8'} ${
        active ? 'bg-cerulean/20 text-sky-light' : 'text-ink-subtle enabled:hover:bg-raised enabled:hover:text-ink'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function CopyButton({ text, label = tr('انسخ', 'Copy'), small = true }: { text: string; label?: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  const copy = () => navigator.clipboard.writeText(text).then(() => setDone(true), () => toast(tr('المتصفح ما سمح بالنسخ', "The browser didn't allow copying")));
  return (
    <IconButton label={done ? tr('انتسخ', 'Copied') : label} small={small} onClick={copy}>
      {done ? <Check size={14} className="text-sky" /> : <Copy size={14} />}
    </IconButton>
  );
}

export const GoEnd = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label={tr('انزل للأخير', 'Go to the end')} title={tr('انزل للأخير', 'Go to the end')} className="absolute bottom-3 start-1/2 flex size-9 translate-x-1/2 animate-rise items-center justify-center rounded-full border border-line-bold bg-card text-ink-muted shadow-xl transition-colors hover:text-ink">
    <ArrowDown size={16} />
  </button>
);

// ---- نص عادي ----
// بأسطره مثل ما انكتب، وكل سطر باتجاهه: كود ملصوق داخل كلام عربي يبقى ينقري
export function Lines({ text, className = '', show = (line) => line }: { text: string; className?: string; show?: (line: string, index: number) => ReactNode }) {
  const dirs = lineDirs(text);
  return (
    <div className={`whitespace-pre-wrap wrap-anywhere ${className}`}>
      {text.split('\n').map((line, i) => <div key={i} dir={dirs[i]} className="min-h-[1lh]">{show(line, i)}</div>)}
    </div>
  );
}

// ---- النواة الصغيرة ----
export type Glow = 'idle' | 'running' | 'waiting' | 'done' | 'error';
const GLOW_LABEL: Record<Glow, string> = { idle: '', running: tr('يشتغل', 'Working'), waiting: tr('ينتظر قرارك', 'Waiting for your decision'), done: tr('خلص', 'Finished'), error: tr('وقف بخطأ', 'Stopped with an error') };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ORBIT = 'M2 12a10 4.2 0 1 0 20 0a10 4.2 0 1 0 -20 0';

export function Nucleus({ state, size = 18, className = '' }: { state: Glow; size?: number; className?: string }) {
  const label = GLOW_LABEL[state];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} className={`nucleus nucleus-${state} ${className}`}>
      <g transform="rotate(-28 12 12)">
        <ellipse className="orbit" cx="12" cy="12" rx="10" ry="4.2" />
      </g>
      <circle className="core" cx="12" cy="12" r="4.1" />
      {state === 'running' && (
        <g transform="rotate(-28 12 12)">
          {reducedMotion() ? <circle className="electron" cx="20" cy="14.5" r="2" /> : (
            <circle className="electron" r="2"><animateMotion dur="1.25s" repeatCount="indefinite" path={ORBIT} /></circle>
          )}
        </g>
      )}
    </svg>
  );
}

export function chatGlow(chat: { status: ChatStatus; error?: unknown; unread?: boolean }): Glow {
  if (chat.status === 'waiting') return 'waiting';
  if (chat.status !== 'idle') return 'running';
  if (chat.error) return 'error';
  return chat.unread ? 'done' : 'idle';
}
export const memberGlow = (status: MemberStatus): Glow => ({ waiting: 'waiting', working: 'running', error: 'error', held: 'idle', idle: 'idle' } as const)[status];
export function teamGlow({ waiting, working, status, reason }: Pick<TeamSummary, 'waiting' | 'working' | 'status' | 'reason'>): Glow {
  if (waiting) return 'waiting';
  if (working || status === 'running') return 'running';
  if (status === 'paused') return reason?.code === 'member_error' ? 'error' : 'waiting';
  return status === 'done' ? 'done' : 'idle';
}

// ---- اختيارات ----
// وحدة من كم خيار. أزرار radio حقيقية مخفية، فالأسهم والقارئ الصوتي يشتغلون لوحدهم
export function Segmented<T extends string>({ label, value, options, onChange, disabled, className = '' }: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-xl border border-line bg-jet p-[3px] ${className}`}>
      {options.map((o) => (
        <label
          key={o.value}
          title={o.title}
          className={`relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 py-1.5 text-[13px] transition-colors has-focus-visible:outline-2 has-focus-visible:outline-sky ${
            disabled ? 'opacity-50' : 'cursor-pointer'
          } ${o.value === value ? 'bg-raised text-white shadow-[inset_0_0_0_1px_var(--color-line-strong)]' : 'text-ink-subtle hover:text-ink'}`}
        >
          <input type="radio" name={name} checked={o.value === value} disabled={disabled} onChange={() => onChange(o.value)} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

const Track = ({ checked, className = '' }: { checked: boolean; className?: string }) => (
  <span aria-hidden className={`relative block h-5 w-9 shrink-0 rounded-full border transition-colors ${checked ? 'border-cerulean bg-cerulean' : 'border-line-bold bg-raised'} ${className}`}>
    <span className={`absolute top-[3px] size-3 rounded-full transition-all ${checked ? 'start-[19px] bg-white' : 'start-[3px] bg-ink-subtle'}`} />
  </span>
);

// المفتاح لوحده، لما اسمه مكتوب يمه
export const Toggle = ({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} title={checked ? tr('طفّيها بهذا المشروع', 'Turn off in this project') : tr('شغّلها بهذا المشروع', 'Turn on in this project')} disabled={disabled} onClick={() => onChange(!checked)} className="rounded-full p-1.5 disabled:opacity-50"><Track checked={checked} /></button>
);

export function Switch({ checked, onChange, children, note, disabled }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  note?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-[9px] px-2.5 py-2 text-start text-[13px] transition-colors enabled:hover:bg-raised disabled:opacity-50">
      <span className="min-w-0 flex-1">
        <span className="block text-ink">{children}</span>
        {note && <span className="mt-0.5 block text-xs leading-relaxed text-ink-subtle">{note}</span>}
      </span>
      <Track checked={checked} className="mt-0.5" />
    </button>
  );
}

// ---- قائمة منبثقة ----
// تستخدم popover مال المتصفح: فوق كل شي، وتنسد بـ Esc أو بالضغط برا، وترجّع التركيز لزرها
export function Popover({ trigger, children, align = 'start', side = 'bottom', className = '' }: {
  trigger: (props: { popoverTarget: string; 'aria-expanded': boolean }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'start' | 'end'; // أي حافة تتساوى مع الزر
  side?: 'top' | 'bottom';
  className?: string;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = panel.current;
    const button = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
    if (!open || !el || !button) return;
    const place = () => {
      const r = button.getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = el;
      const gap = 6;
      const rtl = getComputedStyle(button).direction === 'rtl';
      const x = (align === 'start') === rtl ? r.right - w : r.left;
      const below = window.innerHeight - r.bottom - gap;
      const down = side === 'bottom' ? below >= h || below > r.top : r.top - gap < h && below > r.top;
      el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
      el.style.top = `${Math.max(8, down ? Math.min(r.bottom + gap, window.innerHeight - h - 8) : r.top - gap - h)}px`;
      el.dataset.placed = '';
    };
    place();
    const observer = new ResizeObserver(place); // المحتوى يتحمّل بعد الفتح أحيانًا
    observer.observe(el);
    window.addEventListener('resize', place);
    (el.querySelector<HTMLElement>('[data-autofocus], [aria-checked="true"], [role^="menuitem"]') ?? el).focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      delete el.dataset.placed;
    };
  }, [open, id, align, side]);

  return (
    <>
      {trigger({ popoverTarget: id, 'aria-expanded': open })}
      <div
        ref={panel}
        id={id}
        popover="auto"
        tabIndex={-1}
        onToggle={(e) => setOpen(e.newState === 'open')}
        className={`popover outline-none ${className}`}
      >
        {open && children(() => panel.current?.hidePopover())}
      </div>
    </>
  );
}

// التنقل بالأسهم بين خيارات القائمة
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
  if (!items.length) return;
  e.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + step! + items.length) % items.length;
  items[next].focus();
}

export function MenuList({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="menu" aria-label={label} onKeyDown={moveFocus} className={`flex min-w-52 flex-col p-1.5 ${className}`}>
      {children}
    </div>
  );
}

export function MenuItem({ icon, children, note, checked, danger, disabled, onClick }: {
  icon?: ReactNode;
  children: ReactNode;
  note?: ReactNode;
  checked?: boolean; // موجودة: الخيار واحد من مجموعة
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-start text-[13px] outline-none transition-colors focus-visible:bg-raised enabled:hover:bg-raised disabled:opacity-40 ${danger ? 'text-danger' : 'text-ink'}`}
    >
      {icon && <span className={`mt-[3px] shrink-0 ${danger ? '' : 'text-ink-subtle'}`}>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {note && <span className="mt-0.5 block text-xs leading-relaxed text-ink-subtle">{note}</span>}
      </span>
      {checked && <Check size={15} className="mt-[3px] shrink-0 text-sky" />}
    </button>
  );
}

export const MenuLine = () => <div role="separator" className="mx-2 my-1.5 border-t border-line" />;
export const MenuTitle = ({ children }: { children: ReactNode }) => <p className="px-2.5 pb-1 pt-2 text-xs text-ink-subtle">{children}</p>;

// ---- نافذة ----
export function Dialog({ title, note, onClose, children, className = 'max-w-lg' }: {
  title: ReactNode;
  note?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    // المتصفح يركز على أول زر، وهو السد. الأحسن خانة الكتابة، وإذا ما بيها فالنافذة نفسها
    (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog).focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      onClose={onClose}
      onMouseDown={(e) => e.target === e.currentTarget && ref.current?.close()}
      className={`sheet m-auto outline-none max-h-[min(88dvh,820px)] w-[calc(100vw-24px)] overflow-hidden rounded-[20px] border border-line-strong bg-card p-0 text-ink shadow-2xl ${className}`}
    >
      <div className="flex max-h-[min(88dvh,820px)] flex-col">
        <header className="flex items-start gap-4 px-6 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-kufi text-[21px] font-semibold leading-normal text-white">{title}</h2>
            {note && <div className="mt-1 text-[13px] leading-relaxed text-ink-subtle">{note}</div>}
          </div>
          <IconButton label={tr('سد النافذة', 'Close window')} onClick={() => ref.current?.close()}><X size={17} /></IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}

// سؤال قبل شي ما يرجع
export function ConfirmDialog({ title, children, action, onConfirm, onClose }: {
  title: ReactNode;
  children: ReactNode;
  action: string;
  onConfirm: () => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    await onConfirm();
    onClose();
  };
  return (
    <Dialog title={title} onClose={onClose} className="max-w-md">
      <div className="space-y-5 px-6 pb-6">
        <div className="text-sm leading-[1.9] text-ink-muted">{children}</div>
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={confirm} className={buttons.danger}>{action}</button>
          <button type="button" disabled={busy} onClick={onClose} className={buttons.ghost}>{tr('رجوع', 'Back')}</button>
        </div>
      </div>
    </Dialog>
  );
}

// اسم واحد ينكتب: مجلد جديد، أو عنوان محادثة، أو اسم مشروع
export function PromptDialog({ title, label, value = '', action, maxLength = 120, onSubmit, onClose }: {
  title: ReactNode;
  label: string;
  value?: string;
  action: string;
  maxLength?: number;
  onSubmit: (text: string) => Promise<unknown>; // إذا رجع undefined (فشل) النافذة تبقى مفتوحة
  onClose: () => void;
}) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const done = await onSubmit(text.trim());
    setBusy(false);
    if (done !== undefined) onClose();
  };
  return (
    <Dialog title={title} onClose={onClose} className="max-w-md">
      <form onSubmit={submit} className="space-y-4 px-6 pb-6">
        <div className="space-y-1.5">
          <label htmlFor={id} className="block text-[13px] text-ink-muted">{label}</label>
          <input id={id} dir={dirOf(text)} data-autofocus value={text} maxLength={maxLength} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} className={textInput} />
        </div>
        <button type="submit" disabled={busy || !text.trim()} className={buttons.solid}>{action}</button>
      </form>
    </Dialog>
  );
}

// ---- تنبيه سريع ----
interface Toast {
  id: number;
  text: string;
  tone: 'error' | 'info';
}
let toasts: Toast[] = [];
let nextToast = 0;
const toastListeners = new Set<() => void>();
const setToasts = (next: Toast[]) => {
  toasts = next;
  for (const l of toastListeners) l();
};

export function toast(text: string, tone: Toast['tone'] = 'error') {
  const id = ++nextToast;
  setToasts([...toasts.filter((t) => t.text !== text), { id, text, tone }].slice(-3));
  setTimeout(() => setToasts(toasts.filter((t) => t.id !== id)), tone === 'error' ? 8000 : 4000);
}

// يسوي شي، وإذا فشل يكول ليش
export const attempt = <T,>(work: Promise<T>): Promise<T | undefined> => work.catch((err) => {
  toast(errorText(err));
  return undefined;
});

export function Toaster() {
  const list = useSyncExternalStore((l) => {
    toastListeners.add(l);
    return () => toastListeners.delete(l);
  }, () => toasts);
  const box = useRef<HTMLDivElement>(null);
  // popover حتى يبين فوق أي نافذة مفتوحة. وينعاد فتحه وية كل تنبيه، لأن آخر واحد ينفتح هو الأعلى
  useLayoutEffect(() => {
    box.current!.hidePopover();
    if (list.length) box.current!.showPopover();
  }, [list]);
  return (
    <div ref={box} popover="manual" className="pointer-events-none fixed inset-x-0 bottom-auto top-16 mx-auto w-[min(400px,calc(100vw-32px))] space-y-2 overflow-visible bg-transparent text-inherit">
      {list.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={`pointer-events-auto flex animate-rise items-start gap-2 rounded-xl border bg-card p-3 text-[13px] leading-relaxed shadow-2xl ${t.tone === 'error' ? 'border-danger/40 text-danger' : 'border-sky-deep text-ink'}`}
        >
          <p dir={dirOf(t.text)} className="min-w-0 flex-1 wrap-anywhere">{t.text}</p>
          <IconButton small label={tr('سد التنبيه', 'Dismiss')} onClick={() => setToasts(toasts.filter((x) => x.id !== t.id))}><X size={14} /></IconButton>
        </div>
      ))}
    </div>
  );
}

// ---- متفرقات ----
// مسار بسطر واحد: اسم الملف يبقى ظاهر، والبداية هي اللي تنقص
export function PathText({ path, className = '' }: { path: string; className?: string }) {
  const at = path.lastIndexOf('/') + 1;
  return (
    <bdi dir="ltr" title={path} className={`inline-flex min-w-0 max-w-full font-mono text-[12.5px] ${className}`}>
      {at > 0 && <span className="truncate opacity-60">{path.slice(0, at)}</span>}
      <span className="max-w-full shrink-0 truncate">{path.slice(at)}</span>
    </bdi>
  );
}

export function Delta({ added, removed, className = '' }: { added?: number; removed?: number; className?: string }) {
  if (!added && !removed) return null;
  return (
    <bdi dir="ltr" className={`shrink-0 font-mono text-xs ${className}`}>
      {!!added && <span className="text-sky">+{added}</span>}
      {!!added && !!removed && ' '}
      {!!removed && <span className="text-danger">−{removed}</span>}
    </bdi>
  );
}

// وقت ينعرض نسبي (قبل 5 د) ويتحدث لوحده
export function useNow(every = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

export function useMedia(query: string) {
  return useSyncExternalStore((l) => {
    const media = window.matchMedia(query);
    media.addEventListener('change', l);
    return () => media.removeEventListener('change', l);
  }, () => window.matchMedia(query).matches);
}
