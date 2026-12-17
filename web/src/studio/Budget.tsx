// سقف الصرف: شكد مسموح للمهمة قبل ما توقف لوحدها وتسأل المستخدم
import { ChevronDown, CircleDollarSign } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { tokens } from './format';
import { tr } from './lang';
import { MenuTitle, Popover, Segmented, buttons, textInput } from './parts';
import type { Budget } from './types';

const STEPS = [50_000, 200_000, 500_000, 1_000_000];
const LIMITS = [50, 70, 80, 90];
const NONE = 'none';
const MIN = 10; // بالألف، مثل السيرفر

export const budgetLabel = (b: Budget | null | undefined) => (b ? [b.tokens && tokens(b.tokens), b.limit && `${b.limit}%`].filter(Boolean).join(' · ') : '');

// اللي يكتبه المستخدم بالألف ← عدد التوكن. null: مو رقم صالح
export function parseThousands(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() && Number.isFinite(n) && n >= MIN && n <= 1_000_000 ? Math.round(n * 1000) : null;
}

// used: شكد انصرف من هاي الدفعة
export function BudgetPicker({ value, used = 0, side = 'top', scope, onChange }: {
  value: Budget | null | undefined;
  used?: number;
  side?: 'top' | 'bottom';
  scope: 'chat' | 'team';
  onChange: (budget: Budget | null) => void;
}) {
  const now: Budget = value ?? { tokens: null, limit: null };
  const set = (changes: Partial<Budget>) => {
    const next = { ...now, ...changes };
    onChange(next.tokens === null && next.limit === null ? null : next);
  };
  const label = budgetLabel(value);
  const custom = now.tokens !== null && !STEPS.includes(now.tokens);
  return (
    <Popover
      side={side}
      className="w-[min(350px,calc(100vw-16px))]"
      trigger={(props) => (
        <button type="button" {...props} title={tr('سقف الصرف', 'Spending cap')} aria-label={label ? tr(`سقف الصرف: ${label}`, `Spending cap: ${label}`) : tr('سقف الصرف: بدون', 'Spending cap: none')} className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors hover:bg-raised hover:text-ink aria-expanded:bg-raised aria-expanded:text-ink ${label ? 'text-ink-muted' : 'text-ink-subtle'}`}>
          <CircleDollarSign size={15} />
          {label ? <bdi dir="ltr" className="tabular-nums">{now.tokens !== null && used > 0 ? `${tokens(used)} / ${label}` : label}</bdi> : <span className="@max-md:sr-only">{tr('بدون سقف', 'No cap')}</span>}
          <ChevronDown size={13} className="opacity-60" />
        </button>
      )}
    >
      {() => (
        <div className="space-y-1 p-2.5 text-xs leading-relaxed text-ink-subtle">
          <MenuTitle>{scope === 'team' ? tr('الفريق كله يوقف بعد', 'Stop the whole team after') : tr('يوقف بعد', 'Stop after')}{tr(' (توكن)', ' (tokens)')}</MenuTitle>
          <Segmented
            label={tr('سقف التوكن', 'Token cap')}
            value={now.tokens === null ? NONE : String(now.tokens)}
            options={[{ value: NONE, label: tr('بدون', 'None') }, ...STEPS.map((n) => ({ value: String(n), label: <bdi dir="ltr">{tokens(n)}</bdi> }))]}
            onChange={(v) => set({ tokens: v === NONE ? null : Number(v) })}
          />
          <Custom key={now.tokens ?? 0} value={custom ? now.tokens : null} onSave={(n) => set({ tokens: n })} />
          <MenuTitle>{tr('أو لما يوصل حد الـ 5 ساعات إلى', 'Or when the 5-hour limit reaches')}</MenuTitle>
          <Segmented
            label={tr('سقف حد الـ 5 ساعات', '5-hour limit cap')}
            value={now.limit === null ? NONE : String(now.limit)}
            options={[{ value: NONE, label: tr('بدون', 'None') }, ...LIMITS.map((n) => ({ value: String(n), label: <bdi dir="ltr">{n}%</bdi> }))]}
            onChange={(v) => set({ limit: v === NONE ? null : Number(v) })}
          />
          <p className="px-2.5 pb-1 pt-2">
            {tr('لما يوصل السقف يوقف لوحده وينتظرك، و', 'At the cap it stops on its own and waits for you, and')}{scope === 'team' ? tr('«كمّل» ينطيه', '“Continue” gives it') : tr('رسالتك الجاية تنطيه', 'your next message gives it')}{tr(' نفس القد مرة ثانية. ممكن يعبر السقف شوية، لأن الرد ينحسب بعد ما يبدي.', ' the same amount again. It can go slightly over, because a reply is counted after it starts.')}
          </p>
        </div>
      )}
    </Popover>
  );
}

function Custom({ value, onSave }: { value: number | null; onSave: (tokens: number) => void }) {
  const [text, setText] = useState(value ? String(value / 1000) : '');
  const parsed = parseThousands(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parsed !== null) onSave(parsed);
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2 px-1 pt-1.5">
      <label className="flex flex-1 items-center gap-2">
        {tr('رقم ثاني', 'Another number')}
        <input type="text" inputMode="numeric" dir="ltr" value={text} placeholder="300" onChange={(e) => setText(e.target.value)} className={`${textInput} !w-20 !px-2 !py-1 text-center`} />
        {tr('ألف', 'thousand')}
      </label>
      <button type="submit" disabled={parsed === null || parsed === value} className={`${buttons.outline} !px-3 !py-1`}>{tr('حطه', 'Set')}</button>
    </form>
  );
}
