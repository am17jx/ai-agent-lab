// القائمة الجانبية لمشروع: أقسامه، وجلساته وملفاته، وصرفه اليوم
import { CircleAlert, FileText, Gauge, GitBranch, GitPullRequestArrow, GraduationCap, LayoutDashboard, NotebookPen, Play, Plus, Settings, ShieldCheck, UsersRound, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { urls } from './client';
import { focusDraft } from './drafts';
import { FileTree } from './FileTree';
import { NOUNS, count, tokens } from './format';
import { tr } from './lang';
import { useApp } from './live';
import { IconButton, Segmented, buttons, useNow } from './parts';
import { showPath } from './paths';
import { useQuery } from './query';
import { formatRoute, type Route, type Section } from './route';
import { Sessions } from './Sessions';
import { spent } from './spending';
import { useStored } from './storage';
import { WINDOWS } from './text';
import type { Changes, CheckRun, CopyInfo, IssueList, NoteList, Project, ReportList, RunList, UsageReport } from './types';
import { limitColor, usedPercent } from './Usage';

type ProjectRoute = Extract<Route, { page: 'project' }>;

export function Sidebar({ project, route, changes, activeFile, draftKey, onSettings }: {
  project: Project;
  route: ProjectRoute;
  changes?: Changes;
  activeFile?: string;
  draftKey: string; // الرسالة اللي تنضاف إلها الملفات
  onSettings: () => void;
}) {
  const [tab, setTab] = useStored<'sessions' | 'files'>('sidebar-tab', 'sessions');
  const pid = project.id;
  return (
    <aside aria-label={tr('أقسام المشروع وجلساته وملفاته', 'Project sections, sessions and files')} className="flex w-[272px] min-w-0 shrink-0 flex-col border-e border-line bg-panel">
      <header className="flex items-start gap-2 pb-2 pe-2 ps-4 pt-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[18px] font-semibold leading-8 text-white" title={showPath(project.path)}><bdi>{project.name}</bdi></p>
          {project.branch && <p className="flex items-center gap-1.5 text-xs text-ink-subtle"><GitBranch size={12} className="shrink-0" /><bdi dir="ltr" className="truncate font-mono">{project.branch}</bdi></p>}
        </div>
        <IconButton label={tr('إعدادات المشروع', 'Project settings')} onClick={onSettings}><Settings size={16} /></IconButton>
      </header>
      <SectionNav pid={pid} route={route} />
      <div className="mt-3 flex gap-2 border-t border-line px-3 pb-3 pt-3">
        <a href={formatRoute({ page: 'project', pid })} onClick={() => focusDraft(`new:${pid}`)} className={`${buttons.solid} flex-1 !px-3 hover:bg-cerulean/40`}><Plus size={15} />{tr(' مهمة جديدة', ' New task')}</a>
        <a href={formatRoute({ page: 'project', pid, team: 'new' })} title={tr('فريق جديد: قائد وموظفين تختارهم أو يختارهم هو', 'New team: a lead and specialists, chosen by you or by the lead')} className={`${buttons.outline} !px-3 hover:border-ink-subtle hover:bg-raised`}><UsersRound size={15} />{tr(' فريق', ' Team')}</a>
      </div>
      <Segmented label={tr('شنو ينعرض', 'What to show')} className="mx-3 mb-2" value={tab} onChange={setTab} options={[{ value: 'sessions', label: tr('الجلسات', 'Sessions') }, { value: 'files', label: tr('الملفات', 'Files') }]} />
      {tab === 'sessions' ? <Sessions pid={pid} current={route.chat ?? route.team} /> : <FileTree pid={pid} changes={changes} active={activeFile} draftKey={draftKey} />}
      <TokenStrip pid={pid} />
    </aside>
  );
}

// ---- أقسام المشروع ----
function SectionNav({ pid, route }: { pid: string; route: ProjectRoute }) {
  const issues = useQuery<IssueList>(urls.issues(pid)).data?.counts;
  const tasks = useQuery<NoteList>(urls.notes(pid)).data?.counts.tasks ?? 0;
  const checks = useQuery<{ runs: CheckRun[] }>(urls.checks(pid)).data?.runs ?? [];
  const runs = useQuery<RunList>(urls.run(pid)).data?.runs ?? [];
  const ready = (useQuery<{ copies: CopyInfo[] }>(urls.copies(pid)).data?.copies ?? []).filter((c) => c.files > 0 && !c.busy).length;
  const writing = (useQuery<ReportList>(urls.reports(pid)).data?.runs ?? []).some((r) => r.status === 'running' || r.status === 'queued');
  const asking = useApp()?.chats.filter((c) => c.projectId === pid && c.check && c.waiting > 0) ?? [];
  const waiting = asking.some((c) => c.check !== 'report');
  const checking = checks.some((r) => r.status === 'running' || r.status === 'queued');
  const running = runs.filter((r) => r.status === 'running').length;
  const home = !route.section && !route.chat && !route.team;
  const link = (section?: Section) => ({ href: formatRoute({ page: 'project', pid, section }), active: section ? route.section === section : home });
  return (
    <nav aria-label={tr('أقسام المشروع', 'Project sections')}>
      <ul className="space-y-0.5 px-2">
        <NavLink {...link()} icon={LayoutDashboard}>{tr('نظرة عامة', 'Overview')}</NavLink>
        <NavLink {...link('review')} icon={GitPullRequestArrow} mark={ready > 0 && <span title={tr('نسخ بيها تغييرات تنتظر المراجعة', 'Copies with changes waiting for review')} className="min-w-5 rounded-full bg-cerulean/25 px-1.5 text-center text-[11px] font-medium leading-5 tabular-nums text-sky-light">{ready}<span className="sr-only">{tr(' تنتظر المراجعة', ' waiting for review')}</span></span>}>{tr('المراجعة', 'Review')}</NavLink>
        <NavLink {...link('issues')} icon={CircleAlert} mark={issues && issues.open > 0 && (
          <span title={issues.urgent ? tr(`${issues.urgent} منها مستعجلة`, `${issues.urgent} urgent`) : undefined} className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-medium leading-5 tabular-nums ${issues.urgent ? 'bg-danger/15 text-danger' : 'bg-line-strong text-ink-muted'}`}>{issues.open}<span className="sr-only">{tr(' مفتوحة', ' open')}</span></span>
        )}>{tr('المشاكل', 'Issues')}</NavLink>
        <NavLink {...link('notes')} icon={NotebookPen} mark={tasks > 0 && <span title={tr('مهام بعدها ما خلصت', 'Tasks not done yet')} className="min-w-5 rounded-full bg-line-strong px-1.5 text-center text-[11px] font-medium leading-5 tabular-nums text-ink-muted">{tasks}<span className="sr-only">{tr(' مهام باقية', ' tasks left')}</span></span>}>{tr('الملاحظات والمهام', 'Notes & tasks')}</NavLink>
        <NavLink {...link('checks')} icon={ShieldCheck} mark={waiting ? <Dot className="bg-neon-rose" label={tr('ينتظر قرارك', 'Waiting for your decision')} /> : checking && <Dot className="animate-pulse bg-sky" label={tr('يفحص', 'checking')} />}>{tr('الفحوصات', 'Checks')}</NavLink>
        <NavLink {...link('reports')} icon={FileText} mark={asking.some((c) => c.check === 'report') ? <Dot className="bg-neon-rose" label={tr('ينتظر قرارك', 'Waiting for your decision')} /> : writing && <Dot className="animate-pulse bg-sky" label={tr('ينكتب', 'writing')} />}>{tr('التقارير', 'Reports')}</NavLink>
        <NavLink {...link('run')} icon={Play} mark={running > 0 && <Dot className="animate-pulse bg-sky" label={tr(`${count(running, NOUNS.command)} شغال`, `${count(running, NOUNS.command)} running`)} />}>{tr('التشغيل', 'Run')}</NavLink>
        <NavLink {...link('skills')} icon={GraduationCap}>{tr('المهارات', 'Skills')}</NavLink>
        <NavLink {...link('usage')} icon={Gauge}>{tr('الصرف', 'Usage')}</NavLink>
      </ul>
    </nav>
  );
}

const Dot = ({ className, label }: { className: string; label: string }) => <span role="img" aria-label={label} title={label} className={`me-1.5 size-2 rounded-full ${className}`} />;

function NavLink({ href, active, icon: Icon, mark, children }: { href: string; active: boolean; icon: LucideIcon; mark?: ReactNode; children: ReactNode }) {
  return (
    <li>
      <a href={href} aria-current={active ? 'page' : undefined} className={`flex h-[34px] items-center gap-2.5 rounded-[11px] px-2.5 text-[13.5px] transition-colors ${active ? 'bg-cerulean/22 font-medium text-white' : 'text-ink-muted hover:bg-raised/70 hover:text-ink'}`}>
        <Icon size={16} className={`shrink-0 ${active ? 'text-sky' : 'text-ink-subtle'}`} />
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {mark}
      </a>
    </li>
  );
}

// ---- الصرف قدامك دائمًا ----
function TokenStrip({ pid }: { pid: string }) {
  const now = useNow();
  const usage = useQuery<UsageReport>(urls.usage(pid, 7));
  const main = useApp()?.limits?.windows.find((w) => w.id === 'five_hour');
  const percent = main ? usedPercent(main, now) : 0;
  return (
    <a href={formatRoute({ page: 'project', pid, section: 'usage' })} title={tr('تفاصيل الصرف', 'Usage details')} className="block border-t border-line px-4 py-2.5 text-xs text-ink-subtle transition-colors hover:bg-raised">
      <span className="flex items-baseline justify-between gap-3">
        <span>{tr('صرف المشروع اليوم', 'Project usage today')}</span>
        <span><bdi dir="ltr" className="text-[13px] font-medium tabular-nums text-ink">{usage.data ? tokens(spent(usage.data.today)) : '…'}</bdi>{tr(' توكن', ' tokens')}</span>
      </span>
      {main && (
        <span className="mt-1.5 flex items-center gap-2.5">
          <span className="shrink-0">{WINDOWS.five_hour.name}</span>
          <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-line-strong"><span className={`block h-full rounded-full ${limitColor(percent)}`} style={{ width: `${percent}%` }} /></span>
          <bdi dir="ltr" className="tabular-nums text-ink-muted">{percent}%</bdi>
        </span>
      )}
    </a>
  );
}
