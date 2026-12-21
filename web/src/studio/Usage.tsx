// حساب Claude على هذا الجهاز: نوع الاشتراك، وكم انصرف من حد الخمس ساعات ومن حد الأسبوع
import { useState } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { resetTime } from './format';
import { tr } from './lang';
import { useApp } from './live';
import { Popover, Switch, attempt, useNow } from './parts';
import { codexHint, useInfo } from './Pickers';
import { patchData, useQuery } from './query';
import { WINDOWS, planName } from './text';
import type { CodexInfo, Limits } from './types';

// الحد رجع من آخر مرة عرفناه: المصروف صفر لحد ما توصل أرقام جديدة
export const usedPercent = (w: Limits['windows'][number], now: number) => (w.resetsAt && w.resetsAt <= now ? 0 : Math.min(100, Math.round(w.used * 100)));

export const limitColor = (percent: number) => (percent >= 90 ? 'bg-danger' : percent >= 70 ? 'bg-amber' : 'bg-cerulean');
const stroke = (percent: number) => (percent >= 90 ? 'var(--color-danger)' : percent >= 70 ? 'var(--color-amber)' : 'var(--color-sky)');

function Windows({ limits }: { limits?: Limits | null }) {
  const now = useNow();
  return limits?.windows.map((w) => {
    const percent = usedPercent(w, now);
    return (
      <div key={w.id}>
        <p className="flex justify-between gap-3"><span>{WINDOWS[w.id]?.name ?? tr('حد الاستخدام', 'Usage limit')}</span><bdi dir="ltr" className="tabular-nums text-ink-muted">{percent}%</bdi></p>
        <span aria-hidden className="mt-1 block h-1 rounded-full bg-line-strong"><span className={`block h-full rounded-full transition-[width] duration-500 ${limitColor(percent)}`} style={{ width: `${percent}%` }} /></span>
        {w.resetsAt && w.resetsAt > now && <p className="mt-1">{tr('يرجع ', 'Resets ')}{resetTime(w.resetsAt, now)}</p>}
      </div>
    );
  });
}

const Account = ({ name, plan }: { name: string; plan: string }) => (
  <p className="flex items-center justify-between gap-3 text-[13px] text-ink">
    {name}
    {plan && <bdi dir="ltr" className="rounded-full bg-cerulean/20 px-2.5 py-0.5 text-xs text-sky-light">{plan}</bdi>}
  </p>
);

// خانة ربط Codex. مطفية من البداية، والبرنامج ما يدوّر عليه إلا إذا المستخدم شغّلها
export function CodexLink() {
  const { data, error } = useQuery<CodexInfo>(urls.codex);
  const limits = useApp()?.codexLimits;
  const [turning, setTurning] = useState<boolean | null>(null); // شنو اختار، والسيرفر بعده يفحص
  if (!data) return error && <p role="alert" className="text-xs text-danger">{error.message}</p>;
  const on = turning ?? data.state !== 'off';
  const turn = async (next: boolean) => {
    setTurning(next);
    const link = await attempt(api.setCodex(next));
    if (link) patchData<CodexInfo>(urls.codex, () => link);
    setTurning(null);
  };
  const hint = codexHint(data);
  return (
    <div className="text-xs leading-relaxed text-ink-subtle">
      <Switch checked={on} disabled={turning !== null} onChange={turn} note={on && data.state !== 'ready' ? undefined : on ? tr('موديلاته تبين وية موديلات Claude بكل القوائم.', "Its models appear next to Claude's in every model menu.") : tr('إذا عندك Codex من OpenAI على هذا الجهاز، شغّل الربط. وهو مطفي، كلشي يمشي بـ Claude بس.', 'If you have OpenAI\'s Codex on this computer, turn this on. While it is off, everything runs on Claude only.')}>{tr('ربط Codex', 'Connect Codex')}</Switch>
      <div role="status" className={on ? 'space-y-3 px-2.5 pb-1.5 pt-2' : 'sr-only'}>
        {turning && <p>{tr('يتأكد من Codex على جهازك…', 'Checking Codex on your computer…')}</p>}
        {turning === null && hint && (
          <div className="space-y-1.5">
            <p dir={dirOf(hint)} className="text-amber wrap-anywhere">{hint}</p>
            <button type="button" onClick={() => turn(true)} className="text-sky underline underline-offset-4 hover:text-sky-light">{tr('جرّب من جديد', 'Try again')}</button>
          </div>
        )}
        {turning === null && data.state === 'ready' && <><Account name={tr('مربوط بحسابك', 'Connected to your account')} plan={planName(data.plan)} /><Windows limits={limits} /></>}
      </div>
    </div>
  );
}

function Usage() {
  const limits = useApp()?.limits;
  const info = useInfo();
  return (
    <div className="space-y-3 text-xs leading-relaxed text-ink-subtle">
      <Account name={tr('حساب Claude', 'Claude account')} plan={planName(info.data?.plan ?? '')} />
      {info.error && !info.data && (
        <div className="space-y-1.5 text-danger">
          <p dir={dirOf(info.error.message)} className="wrap-anywhere">{info.error.message}</p>
          <button type="button" onClick={info.reload} disabled={info.loading} className="text-sky underline underline-offset-4 hover:text-sky-light">{tr('جرّب من جديد', 'Try again')}</button>
        </div>
      )}
      <Windows limits={limits} />
      {!limits?.windows.length && !info.error && <p>{tr('الاستخدام ينحسب من اشتراكك، وقد باقي من الحد يبين بعد أول رسالة.', "Usage counts against your plan. What's left of the limit shows after the first message.")}</p>}
      <div className="border-t border-line pt-1.5"><div className="-mx-2.5"><CodexLink /></div></div>
    </div>
  );
}

export const UsageCard = () => <section aria-label={tr('الاستخدام', 'Usage')} className="rounded-[14px] surface p-3.5"><Usage /></section>;

// بالشريط الضيق: حلقة بأعلى نسبة، والتفاصيل لما تنضغط
export function UsageButton() {
  const now = useNow();
  const app = useApp();
  const limits = app?.limits ?? app?.codexLimits;
  const percent = Math.max(0, ...[app?.limits, app?.codexLimits].flatMap((l) => l?.windows ?? []).map((w) => usedPercent(w, now)));
  return (
    <Popover
      side="top"
      className="w-[250px] p-4"
      trigger={(props) => (
        <button type="button" {...props} aria-label={limits ? tr(`الاستخدام ${percent}%`, `Usage ${percent}%`) : tr('الاستخدام', 'Usage')} title={tr('الاستخدام', 'Usage')} className="flex size-10 items-center justify-center rounded-xl text-ink-subtle transition-colors hover:bg-raised hover:text-ink aria-expanded:bg-raised">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden className="-rotate-90">
            <circle cx="12" cy="12" r="9" fill="none" stroke="var(--color-line-bold)" strokeWidth="2.6" />
            {percent > 0 && <circle cx="12" cy="12" r="9" fill="none" stroke={stroke(percent)} strokeWidth="2.6" strokeLinecap="round" pathLength="100" strokeDasharray={`${percent} 100`} />}
          </svg>
        </button>
      )}
    >
      {() => <Usage />}
    </Popover>
  );
}
