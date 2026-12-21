// صرف الفريق وهو يشتغل: شريط صغير دائمًا قدامك، وينفتح على منو يصرف وشكد انأخذ من حد الاشتراك
import { ChevronDown, Gauge } from 'lucide-react';
import { tokens } from './format';
import { tr } from './lang';
import { useApp } from './live';
import { Popover, useNow } from './parts';
import { useInfo } from './Pickers';
import { formatRoute } from './route';
import { money, risePercent, teamSpend } from './spending';
import { WINDOWS, engineOf, personName } from './text';
import type { Limits, TeamState } from './types';
import { limitColor, usedPercent } from './Usage';

const Num = ({ children, className = '' }: { children: string; className?: string }) => <bdi dir="ltr" className={`tabular-nums ${className}`}>{children}</bdi>;

function Bar({ percent, color }: { percent: number; color: string }) {
  return <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-line-strong"><span className={`block h-full rounded-full transition-[width] duration-500 ${color}`} style={{ width: `${percent}%` }} /></span>;
}

export function SpendDetails({ state, limits, codexLimits, now, plan = '', onPick }: { state: TeamState; limits: Limits | null; codexLimits?: Limits | null; now: number; plan?: string; onPick?: () => void }) {
  const spend = teamSpend(state.members);
  const most = Math.max(1, ...spend.members.map((m) => m.tokens));
  // كل محرك بحدوده، واللي ما مشترك بهذا الفريق ما ينعرض. rise: اسمه بسجل الفريق (شوف team.js)
  const engines = new Set(state.members.map((m) => engineOf(m.model)));
  const windows = [
    ...(engines.has('claude') ? limits?.windows ?? [] : []).filter((w) => WINDOWS[w.id]).map((w) => ({ ...w, key: w.id, name: WINDOWS[w.id].name })),
    ...(engines.has('codex') ? codexLimits?.windows ?? [] : []).map((w) => ({ ...w, key: `codex_${w.id}`, name: `Codex: ${WINDOWS[w.id]?.name ?? tr('حد الاستخدام', 'Usage limit')}` })),
  ];
  return (
    <div className="space-y-4 p-4 text-xs leading-relaxed text-ink-subtle">
      <section>
        <h3 className="mb-2 text-[13px] text-ink">{tr('منو يصرف', 'Who is using tokens')}</h3>
        <ul className="space-y-2">
          {spend.members.map((m) => (
            <li key={m.id}>
              <a href={formatRoute({ page: 'project', pid: state.projectId, team: state.id, member: m.id })} onClick={onPick} className="block rounded-md text-ink-muted hover:text-ink">
                <span className="mb-1 flex justify-between gap-3"><bdi className="truncate">{personName(m.name)}</bdi><Num>{tokens(m.tokens)}</Num></span>
                <Bar percent={(m.tokens / most) * 100} color="bg-cerulean" />
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-2.5">{tr('قرا ', 'Read ')}<Num className="text-ink-muted">{tokens(spend.read)}</Num>{tr(' جديد، وكتب ', ' new, wrote ')}<Num className="text-ink-muted">{tokens(spend.written)}</Num>.{spend.cached > 0 && <>{tr(' وأعاد قراية ', ' Re-read ')}<Num className="text-ink-muted">{tokens(spend.cached)}</Num>{tr(' من الذاكرة المؤقتة: هذن أرخص بهواي، وما داخلات بالمجموع.', ' from the cache: much cheaper, and not counted in the total.')}</>}</p>
      </section>

      {windows.length > 0 && (
        <section className="space-y-2.5 border-t border-line pt-3.5">
          <h3 className="text-[13px] text-ink">{tr('حدود اشتراكك', "Your plan's limits")}</h3>
          {windows.map((w) => {
            const percent = usedPercent(w, now);
            const rise = state.limits?.find((x) => x.id === w.key)?.rise;
            return (
              <div key={w.key}>
                <p className="mb-1 flex justify-between gap-3"><span>{w.name}</span><Num className="text-ink-muted">{`${percent}%`}</Num></p>
                <Bar percent={percent} color={limitColor(percent)} />
                {rise !== undefined && <p className="mt-1">{rise > 0 ? <>{tr('زاد ', 'Up ')}<Num className="text-ink-muted">{risePercent(rise)}</Num>{tr(' والفريق يشتغل', ' while the team worked')}</> : tr('بعده ما زاد من بدا الفريق', 'No increase yet since the team started')}</p>}
              </div>
            );
          })}
          <p>{tr('الزيادة بيها أي شي ثاني شغلته بنفس الحساب بهالوقت.', 'The increase includes anything else you ran on the same account in that time.')}</p>
        </section>
      )}

      {spend.cost > 0 && (
        <p className="border-t border-line pt-3.5">{plan === 'API' ? tr('الكلفة تقريبًا', 'Approximate cost') : tr('لو بأسعار الـ API، يعادل', 'At API prices, about')} <Num className="text-ink-muted">{money(spend.cost)}</Num>{plan === 'API' ? '.' : tr('. وية الاشتراك ما تدفع هذا المبلغ.', ". With a subscription you don't pay this amount.")}{tr(' يتحدّث لما تخلص كل جولة.', ' Updates when each turn ends.')}</p>
      )}
    </div>
  );
}

export function SpendStrip({ state }: { state: TeamState }) {
  const now = useNow();
  const app = useApp();
  const limits = app?.limits ?? null;
  const info = useInfo();
  const { total } = teamSpend(state.members);
  if (!total) return null;
  const main = limits?.windows.find((w) => w.id === 'five_hour');
  const percent = main ? usedPercent(main, now) : 0;
  const rise = state.limits?.find((w) => w.id === 'five_hour')?.rise ?? 0;
  const alarm = percent >= 90 ? 'text-danger' : percent >= 70 ? 'text-amber' : 'text-ink';
  return (
    <div className="border-b border-line px-3 py-1">
      <Popover
        className="max-h-[70vh] w-[min(330px,calc(100vw-16px))] overflow-y-auto"
        trigger={(props) => (
          <button type="button" {...props} title={tr('شوف منو يصرف', 'See who is using tokens')} className="flex w-full items-center gap-x-4 rounded-lg px-2 py-1.5 text-start text-[13px] text-ink-subtle transition-colors hover:bg-raised aria-expanded:bg-raised">
            <Gauge size={15} aria-hidden className="shrink-0" />
            <span className="shrink-0"><span className="max-sm:sr-only">{tr('صرف الفريق ', 'Team usage ')}</span><Num className="font-medium text-ink">{tokens(total)}</Num>{tr(' توكن', ' tokens')}</span>
            {main && (
              <span className="flex min-w-0 items-center gap-2">
                <span className="shrink-0">{WINDOWS.five_hour.name}</span>
                <span className="w-16 shrink-0 max-sm:hidden"><Bar percent={percent} color={limitColor(percent)} /></span>
                <Num className={`font-medium ${alarm}`}>{`${percent}%`}</Num>
                {rise > 0 && <span className="truncate max-sm:hidden">{tr('زاد ', 'Up ')}<Num>{risePercent(rise)}</Num>{tr(' من بدا الفريق', ' since the team started')}</span>}
              </span>
            )}
            <ChevronDown size={14} aria-hidden className="ms-auto shrink-0" />
          </button>
        )}
      >
        {(close) => <SpendDetails state={state} limits={limits} codexLimits={app?.codexLimits} now={now} plan={info.data?.plan} onPick={close} />}
      </Popover>
    </div>
  );
}
