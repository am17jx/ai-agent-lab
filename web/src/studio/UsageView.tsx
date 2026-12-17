// صرف المشروع: شكد، ومتى، ومنو صرفه. الأرقام من سجلات Claude على هذا الجهاز، فيدخل بيها شغل الترمينال هم
import { FileText, Gauge, MessageCircle, ShieldCheck, SquareTerminal, UsersRound, type LucideIcon } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { urls } from './client';
import { dirOf } from './direction';
import { NOUNS, ago, count, tokens } from './format';
import { BACK_KEY, FORWARD_KEY, tr } from './lang';
import { Segmented, useNow } from './parts';
import { useInfo } from './Pickers';
import { useQuery } from './query';
import { formatRoute } from './route';
import { Blank, Heading, Problem, SectionPage, Waiting } from './Section';
import { spent } from './spending';
import { useStored } from './storage';
import { LEAD_NAME, PLACES_USED } from './text';
import type { Catalog, Project, TokenUsage, UsageReport } from './types';
import { UsageCard } from './Usage';
import { dayName, dayShort, labelled, niceMax } from './usageChart';

const SPANS = ['7', '30', '90'] as const;
const SESSIONS = 10;
const Num = ({ children, className = 'text-ink' }: { children: ReactNode; className?: string }) => <bdi dir="ltr" className={`tabular-nums ${className}`}>{children}</bdi>;

// وقت أطول ينحسب أول مرة: الأرقام القديمة تبقى معروضة لحد ما توصل الجديدة
function useReport(pid: string, span: string) {
  const query = useQuery<UsageReport>(urls.usage(pid, Number(span)));
  const [last, setLast] = useState<UsageReport>();
  if (query.data && query.data !== last) setLast(query.data);
  return { report: query.data ?? last, error: query.error };
}

export function UsageView({ project }: { project: Project }) {
  const pid = project.id;
  const now = useNow();
  const [span, setSpan] = useStored<(typeof SPANS)[number]>('usage-span', '30');
  const { report, error } = useReport(pid, span);
  const roles = useQuery<Catalog>(urls.catalog).data?.roles;
  const models = useInfo().data?.models ?? [];
  const total = spent(report?.total);

  const roleName = (id: string) => (id === 'lead' ? LEAD_NAME : id === 'custom' ? tr('موظفين بدور خاص', 'Specialists with a custom role') : roles?.find((r) => r.id === id)?.name ?? id);
  const modelName = (id: string) => models.find((m) => m.value !== 'default' && m.resolved === id)?.name ?? id.replace(/^claude-/, '').replace(/-\d{8}$/, '');

  return (
    <SectionPage
      icon={Gauge}
      title={tr('الصرف', 'Usage')}
      note={tr('التوكنز اللي انصرفت على هذا المشروع: من المحادثات، والفرق، والفحوصات، ومن Claude Code بالترمينال هم.', 'The tokens used on this project: by chats, teams and checks, and by Claude Code in the terminal too.')}
      actions={<Segmented label={tr('الفترة', 'Period')} value={span} onChange={setSpan} options={SPANS.map((n) => ({ value: n, label: n === '7' ? tr('7 أيام', '7 days') : tr(`${n} يوم`, `${n} days`) }))} />}
    >
      {!report && (error ? <Problem error={error} /> : <Waiting />)}
      {report && (
        <>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-px overflow-hidden rounded-[16px] border border-line bg-line">
            <Stat label={tr(`بآخر ${report.days.length} ${report.days.length === 7 ? 'أيام' : 'يوم'}`, `Last ${report.days.length} ${report.days.length === 7 ? 'days' : 'days'}`)} value={tokens(total)} note={count(report.sessionCount, NOUNS.session)} strong />
            <Stat label={tr('اليوم', 'Today')} value={tokens(spent(report.today))} note={tr(`كتب ${tokens(report.today.output)}`, `wrote ${tokens(report.today.output)}`)} />
            <Stat label={tr('كتبه Claude', 'Written by Claude')} value={tokens(report.total.output)} note={tr('الأغلى بالتوكنز', 'The most expensive tokens')} />
            <Stat label={tr('أعاد قرايته من الذاكرة', 'Re-read from the cache')} value={tokens(report.total.cacheRead)} note={tr('أرخص بهواي، وبرا المجموع', 'Much cheaper, and not in the total')} />
          </dl>

          {total > 0 ? (
            <>
              <DailyChart days={report.days} />
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                <Breakdown title={tr('وين انصرف', 'Where it went')} total={total} rows={report.places.map((p) => ({ name: PLACES_USED[p.place], usage: p }))} />
                <Breakdown title={tr('أي موديل', 'Which model')} total={total} rows={report.models.map((m) => ({ name: modelName(m.model), usage: m }))} />
                {report.roles.length > 0 && <Breakdown title={tr('أي موظف', 'Which specialist')} total={spent(report.roles.reduce(add, NONE))} rows={report.roles.map((r) => ({ name: roleName(r.role), usage: r }))} />}
              </div>
              <TopSessions pid={pid} list={report.sessions} now={now} />
            </>
          ) : <Blank icon={Gauge} title={tr('ما انصرف شي بهاي الفترة', 'Nothing was used in this period')}>{tr('أول ما يشتغل Claude على المشروع تبين الأرقام هنا.', 'The numbers show up here as soon as Claude works on the project.')}</Blank>}
        </>
      )}
      <section aria-label={tr('حدود اشتراكك', "Your plan's limits")} className="max-w-sm"><Heading>{tr('حدود اشتراكك', "Your plan's limits")}</Heading><UsageCard /></section>
    </SectionPage>
  );
}

const NONE: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
const add = (a: TokenUsage, b: TokenUsage): TokenUsage => ({ input: a.input + b.input, output: a.output + b.output, cacheWrite: a.cacheWrite + b.cacheWrite, cacheRead: a.cacheRead + b.cacheRead });

const Stat = ({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) => (
  <div className="bg-card px-4 py-3.5">
    <dt className="text-xs text-ink-subtle">{label}</dt>
    <dd className={`mt-1.5 font-figure font-medium leading-9 ${strong ? 'text-[28px] text-white' : 'text-[19px]'}`}><Num>{value}</Num></dd>
    <dd className="text-xs text-ink-subtle">{note}</dd>
  </div>
);

// ---- الصرف كل يوم ----
function DailyChart({ days }: { days: UsageReport['days'] }) {
  const [table, setTable] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const max = niceMax(Math.max(...days.map(spent)));
  const names = labelled(days.length);
  const shown = at === null ? null : days[at];
  const move = (e: KeyboardEvent) => {
    const step = e.key === FORWARD_KEY ? 1 : e.key === BACK_KEY ? -1 : 0; // الأقدم أول
    if (e.key === 'Escape') setAt(null);
    if (!step) return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(days.length - 1, (i ?? days.length - (step < 0 ? 0 : 1)) + step)));
  };
  return (
    <section aria-label={tr('الصرف كل يوم', 'Usage per day')}>
      <Heading aside={<button type="button" onClick={() => setTable(!table)} className="text-xs text-sky hover:text-sky-light">{table ? tr('اعرض الرسم', 'Show chart') : tr('اعرض جدول', 'Show table')}</button>}>{tr('الصرف كل يوم', 'Usage per day')}</Heading>
      {table ? (
        <div className="max-h-[300px] overflow-auto rounded-[16px] surface">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-card text-xs text-ink-subtle"><tr>{[tr('اليوم', 'Day'), tr('المجموع', 'Total'), tr('قرا جديد', 'New read'), tr('كتب', 'Written'), tr('من الذاكرة', 'From cache')].map((h) => <th key={h} scope="col" className="px-4 py-2 text-start font-normal">{h}</th>)}</tr></thead>
            <tbody>
              {days.toReversed().filter((d) => spent(d) + d.cacheRead > 0).map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <th scope="row" className="px-4 py-1.5 text-start font-normal text-ink-muted">{dayName(d.day)}</th>
                  {[spent(d), d.input + d.cacheWrite, d.output, d.cacheRead].map((n, i) => <td key={i} className="px-4 py-1.5"><Num className={i ? 'text-ink-muted' : 'text-ink'}>{tokens(n)}</Num></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-[16px] surface px-4 pb-3 pt-5">
          <div className="flex gap-3">
            <div aria-hidden className="relative h-[170px] w-9 shrink-0 text-[11px] text-ink-subtle">
              {[0, 0.5, 1].map((f) => <span key={f} className="absolute end-0 -translate-y-1/2" style={{ top: `${f * 100}%` }}><Num className="text-ink-subtle">{tokens(max * (1 - f))}</Num></span>)}
            </div>
            <div
              tabIndex={0}
              role="group"
              aria-label={tr('أعمدة الصرف اليومي. تنقل بالأسهم', 'Daily usage bars. Move with the arrow keys')}
              onKeyDown={move}
              onMouseLeave={() => setAt(null)}
              onBlur={() => setAt(null)}
              className="relative h-[170px] min-w-0 flex-1 rounded outline-offset-4"
            >
              {[0, 0.5, 1].map((f) => <span key={f} aria-hidden className={`absolute inset-x-0 h-px ${f === 1 ? 'bg-line-bold' : 'bg-line'}`} style={{ top: `${f * 100}%` }} />)}
              <div className="absolute inset-0 flex">
                {days.map((d, i) => (
                  <div key={d.day} onMouseEnter={() => setAt(i)} className={`flex h-full min-w-0 flex-1 items-end justify-center px-px ${at === i ? 'bg-raised' : ''}`}>
                    <span className={`block w-full max-w-6 rounded-t-[4px] transition-colors ${at === i || (at === null && i === days.length - 1) ? 'bg-sky' : 'bg-cerulean'}`} style={{ height: spent(d) ? `max(2px, ${(spent(d) / max) * 100}%)` : 0 }} />
                  </div>
                ))}
              </div>
              {shown && (
                <div role="status" className="pointer-events-none absolute bottom-full z-10 mb-1 w-44 rounded-xl border border-line-strong bg-raised px-3 py-2 text-xs leading-5 text-ink-subtle shadow-2xl" style={{ insetInlineStart: `clamp(0px, calc(${((at! + 0.5) / days.length) * 100}% - 88px), calc(100% - 176px))` }}>
                  <p className="text-ink">{dayName(shown.day)}</p>
                  <p><Num className="text-[14px] font-semibold text-ink">{tokens(spent(shown))}</Num>{tr(' توكن', ' tokens')}</p>
                  <p>{tr('قرا ', 'read ')}<Num className="text-ink-muted">{tokens(shown.input + shown.cacheWrite)}</Num>{tr(' · كتب ', ' · wrote ')}<Num className="text-ink-muted">{tokens(shown.output)}</Num></p>
                </div>
              )}
            </div>
          </div>
          <div aria-hidden className="ms-12 mt-2 flex text-[11px] text-ink-subtle">
            {days.map((d, i) => <span key={d.day} className="relative h-4 min-w-0 flex-1">{names.has(i) && <span className={`absolute top-0 whitespace-nowrap ${i === days.length - 1 ? 'end-0' : 'start-1/2 translate-x-1/2'}`}><Num className="text-ink-subtle">{dayShort(d.day)}</Num></span>}</span>)}
          </div>
        </div>
      )}
    </section>
  );
}

// ---- التقسيم ----
function Breakdown({ title, rows, total }: { title: string; rows: { name: string; usage: TokenUsage }[]; total: number }) {
  const list = rows.map((r) => ({ name: r.name, tokens: spent(r.usage) })).filter((r) => r.tokens > 0);
  if (!list.length) return null;
  const most = list[0].tokens;
  return (
    <section aria-label={title} className="rounded-[16px] surface px-4 py-3.5">
      <h2 className="mb-3 text-[15.5px] font-semibold text-white">{title}</h2>
      <ul className="space-y-2.5">
        {list.map((r) => (
          <li key={r.name} className="text-[13px]">
            <span className="mb-1 flex items-baseline justify-between gap-3"><bdi className="truncate text-ink-muted">{r.name}</bdi><span className="shrink-0 text-xs"><Num>{tokens(r.tokens)}</Num> <Num className="text-ink-subtle">{`${Math.round((r.tokens / total) * 100)}%`}</Num></span></span>
            <span aria-hidden className="block h-1.5 rounded-full bg-line"><span className="block h-full rounded-full bg-cerulean" style={{ width: `${Math.max(1, (r.tokens / most) * 100)}%` }} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- الجلسات اللي صرفت أكثر ----
const KIND_ICON: Record<UsageReport['sessions'][number]['kind'], LucideIcon> = { chat: MessageCircle, team: UsersRound, check: ShieldCheck, report: FileText, outside: SquareTerminal };

function TopSessions({ pid, list, now }: { pid: string; list: UsageReport['sessions']; now: number }) {
  const linkOf = ({ id, kind }: UsageReport['sessions'][number]) => {
    if (kind === 'team') return formatRoute({ page: 'project', pid, team: id });
    if (kind === 'check') return formatRoute({ page: 'project', pid, section: 'checks', item: id });
    if (kind === 'report') return formatRoute({ page: 'project', pid, section: 'reports', item: id });
    return formatRoute({ page: 'project', pid, chat: id });
  };
  return (
    <section aria-label={tr('أكثر الجلسات صرفًا', 'Sessions that used the most')}>
      <Heading>{tr('أكثر الجلسات صرفًا', 'Sessions that used the most')}</Heading>
      <ul className="divide-y divide-line overflow-hidden rounded-[16px] surface">
        {list.slice(0, SESSIONS).map((s) => {
          const Icon = KIND_ICON[s.kind];
          const title = (s.kind === 'check' ? tr(`فحص ${s.title}`, `${s.title} check`) : s.kind === 'report' ? tr(`تقرير: ${s.title}`, `Report: ${s.title}`) : s.title) || tr('بدون عنوان', 'Untitled');
          return (
            <li key={s.id}>
              <a href={linkOf(s)} className="flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors hover:bg-raised/60">
                <Icon size={15} className="shrink-0 text-ink-subtle" />
                <span dir={dirOf(title)} className="min-w-0 flex-1 truncate text-page text-ink">{title}</span>
                <Num className="shrink-0 font-medium text-ink">{tokens(spent(s))}</Num>
                <span className="w-16 shrink-0 text-end text-xs text-ink-subtle">{ago(s.at, now)}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
