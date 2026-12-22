// أول صفحة: كل المشاريع، وشنو يشتغل هسه بيها، والمجلدات اللي استخدمت بيها Claude من قبل
import { CircleAlert, Ellipsis, FolderOpen, FolderX, GitBranch, Trash2, UsersRound } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { AgentBot } from '../AgentBot';
import { Astrolabe } from './Astrolabe';
import { urls } from './client';
import { dirOf } from './direction';
import { FolderPicker, openFolder } from './FolderPicker';
import { NOUNS, ago, count } from './format';
import { tr } from './lang';
import { activityOf, useApp } from './live';
import { Logo } from './Logo';
import { projectMarks, projectTones } from './marks';
import { MenuItem, MenuList, Nucleus, Popover, buttons, chatGlow, teamGlow, useNow, type Glow } from './parts';
import { showPath } from './paths';
import { RemoveProject } from './ProjectSettings';
import { useQuery } from './query';
import { LanguageButton, ProjectMark, activityText } from './Rail';
import { chatActive, teamActive } from './reduce';
import { chatRoute, formatRoute } from './route';
import { System } from './System';
import type { AppState, Project, ProjectList, Suggestion } from './types';
import { CodexLink, UsageButton } from './Usage';

const SUGGESTIONS = 5;
const NOTE: Record<Glow, string> = { waiting: tr('ينتظر قرارك', 'Waiting for your decision'), running: tr('يشتغل', 'Working'), error: tr('وقف بخطأ', 'Stopped with an error'), done: tr('خلص', 'Finished'), idle: '' };

const Stack = ({ stack }: { stack: string[] }) => stack.length > 0 && (
  <ul className="flex flex-wrap gap-1.5" dir="ltr">
    {stack.slice(0, 4).map((s) => <li key={s} className="rounded-full border border-line-strong px-2 py-px text-[11px] text-ink-subtle">{s}</li>)}
  </ul>
);

// إذا المسار طويل تنقص بدايته: نهايته هي اللي تميّز المجلد
const FolderPath = ({ path }: { path: string }) => <span dir="rtl" title={path} className="block truncate text-page font-mono text-[11.5px] text-ink-subtle"><bdi dir="ltr">{path}</bdi></span>;

// ---- الشغال هسه ----
function Active({ app, projects }: { app: AppState | null; projects: Project[] }) {
  const nameOf = (pid: string) => projects.find((p) => p.id === pid)?.name ?? '';
  const list = [
    ...(app?.chats ?? []).filter(chatActive).map((c) => ({ id: c.id, pid: c.projectId, title: c.title, glow: chatGlow(c), team: false, href: formatRoute(chatRoute(c)) })),
    ...(app?.teams ?? []).filter(teamActive).map((t) => ({ id: t.id, pid: t.projectId, title: t.goal, glow: teamGlow(t), team: true, href: formatRoute({ page: 'project', pid: t.projectId, team: t.id }) })),
  ];
  if (!list.length) return null;
  const rank: Record<Glow, number> = { waiting: 0, error: 1, running: 2, done: 3, idle: 4 };
  list.sort((a, b) => rank[a.glow] - rank[b.glow]);
  return (
    <section aria-label={tr('الشغال هسه', 'Running now')} className="rounded-[20px] surface">
      <h2 className="px-5 pb-1 pt-4 text-[13px] text-ink-subtle">{tr('الشغال هسه', 'Running now')}</h2>
      <ul className="px-2 pb-2">
        {list.map((x) => (
          <li key={x.id}>
            <a href={x.href} className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-raised">
              <Nucleus state={x.glow} size={20} />
              <span dir={dirOf(x.title)} className="min-w-0 flex-1 truncate text-page text-sm text-ink">{x.title || tr('محادثة جديدة', 'New chat')}</span>
              {x.team && <UsersRound size={14} className="shrink-0 text-ink-subtle" aria-label={tr('فريق', 'Team')} />}
              <bdi className="max-w-[35%] shrink-0 truncate text-xs text-ink-subtle">{nameOf(x.pid)}</bdi>
              <span className={`w-20 shrink-0 text-end text-xs ${x.glow === 'waiting' ? 'text-rose-light' : x.glow === 'error' ? 'text-danger' : 'text-sky'}`}>{NOTE[x.glow]}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- بطاقة مشروع ----
function Card({ project, mark, tone, app, now, onRemove }: { project: Project; mark?: string; tone?: string; app: AppState | null; now: number; onRemove: () => void }) {
  const activity = activityOf(app, project);
  const note = activityText(activity);
  const path = showPath(project.path);
  return (
    <li className="group/card relative">
      <a
        href={formatRoute({ page: 'project', pid: project.id })}
        style={tone ? ({ '--tone': tone } as CSSProperties) : undefined}
        className={`world group/mark flex h-full flex-col gap-4 rounded-[22px] border p-5 transition-[border-color,translate] hover:-translate-y-0.5 ${activity.waiting ? 'border-neon-rose/60' : 'border-line'} ${project.exists ? '' : 'opacity-60'}`}
      >
        <span className="flex items-center gap-3.5">
          {project.exists ? <ProjectMark mark={mark} tone={tone} activity={activity} size={48} /> : <span className="flex size-12 items-center justify-center rounded-full border border-dashed border-line-bold text-ink-subtle"><FolderX size={20} /></span>}
          <span className="min-w-0 flex-1 pe-7">
            <bdi className="block truncate text-page text-[17px] font-semibold text-ink">{project.name}</bdi>
            <FolderPath path={path} />
          </span>
        </span>
        <Stack stack={project.stack} />
        <span className="mt-auto flex items-center gap-3 text-xs text-ink-subtle">
          {project.branch && <span className="flex min-w-0 items-center gap-1.5"><GitBranch size={12} className="shrink-0" /><bdi dir="ltr" className="truncate font-mono">{project.branch}</bdi></span>}
          {project.issues.open > 0 && <span title={project.issues.urgent ? tr(`${project.issues.urgent} منها مستعجلة`, `${project.issues.urgent} urgent`) : undefined} className={`flex shrink-0 items-center gap-1 ${project.issues.urgent ? 'text-danger' : ''}`}><CircleAlert size={12} /> {count(project.issues.open, NOUNS.issue)}</span>}
          <span className={`ms-auto shrink-0 ${activity.waiting ? 'text-rose-light' : note ? 'text-sky' : ''}`}>{project.exists ? note || ago(Date.parse(project.openedAt), now) : tr('المجلد مو موجود', "The folder doesn't exist")}</span>
        </span>
      </a>
      <span className="absolute end-3 top-4 opacity-0 transition-opacity focus-within:opacity-100 group-hover/card:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100">
        <Popover align="end" trigger={(props) => <button type="button" {...props} aria-label={tr(`خيارات ${project.name}`, `Options for ${project.name}`)} className="flex size-8 items-center justify-center rounded-lg text-ink-subtle hover:bg-line-strong hover:text-ink"><Ellipsis size={16} /></button>}>
          {(close) => <MenuList label={tr('خيارات المشروع', 'Project options')}><MenuItem danger icon={<Trash2 size={14} />} note={tr('المجلد وملفاته يبقون على جهازك', 'The folder and its files stay on your computer')} onClick={() => { close(); onRemove(); }}>{tr('شيله من القائمة', 'Remove from the list')}</MenuItem></MenuList>}
        </Popover>
      </span>
    </li>
  );
}

// ---- مجلدات من تاريخ Claude ----
function Suggestions({ list, now }: { list: Suggestion[]; now: number }) {
  const [all, setAll] = useState(false);
  const [opening, setOpening] = useState('');
  if (!list.length) return null;
  const open = async (path: string) => {
    setOpening(path);
    await openFolder(path);
    setOpening('');
  };
  return (
    <section aria-label={tr('مجلدات استخدمت بيها Claude', "Folders you've used Claude in")} className="rounded-[20px] surface">
      <h2 className="px-5 pb-1 pt-4 text-[13px] text-ink-subtle">{tr('مجلدات استخدمت بيها Claude من قبل', "Folders you've used Claude in before")}</h2>
      <ul className="px-2 pb-2">
        {(all ? list : list.slice(0, SUGGESTIONS)).map((s) => (
          <li key={s.path}>
            <button type="button" disabled={opening !== ''} onClick={() => open(s.path)} className="group/open flex w-full items-center gap-3.5 rounded-xl px-3 py-2.5 text-start transition-colors enabled:hover:bg-raised">
              {opening === s.path ? <Nucleus state="running" size={18} /> : <FolderOpen size={18} strokeWidth={1.7} className="shrink-0 text-ink-subtle group-hover/open:text-sky" />}
              <span className="min-w-0 flex-1">
                <bdi className="block truncate text-page text-sm text-ink">{s.name}</bdi>
                <FolderPath path={showPath(s.path)} />
              </span>
              <span className="shrink-0 text-end text-xs leading-relaxed text-ink-subtle">{count(s.chats, NOUNS.chat)}<br />{ago(s.lastActivity, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!all && list.length > SUGGESTIONS && <button type="button" onClick={() => setAll(true)} className="mx-5 mb-4 text-[13px] text-sky hover:text-sky-light">{tr('اعرض الكل (', 'Show all (')}{list.length})</button>}
    </section>
  );
}

export function Projects() {
  const now = useNow();
  const app = useApp();
  const { data, error } = useQuery<ProjectList>(urls.projects);
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<Project | null>(null);
  const projects = data ? [...data.projects].sort((a, b) => b.openedAt.localeCompare(a.openedAt)) : [];
  const marks = useMemo(() => projectMarks(data?.projects ?? []), [data]);
  const tones = useMemo(() => projectTones(data?.projects ?? []), [data]);
  const empty = data !== undefined && !projects.length;
  const openButton = <button type="button" onClick={() => setPicking(true)} className={`${buttons.primary} !px-5 !py-2.5 !text-sm`}><FolderOpen size={17} />{tr(' افتح مجلد', ' Open a folder')}</button>;
  return (
    <div className="studio night-sky min-h-dvh overflow-x-clip">
      <main className="mx-auto max-w-[1120px] animate-screen space-y-6 px-5 pb-14 pt-6">
      <div className="flex items-center justify-between"><Logo /><span className="flex items-center gap-1"><LanguageButton full /><UsageButton /></span></div>
      {empty ? (
        <section className="flex flex-wrap-reverse items-center gap-x-10 gap-y-4 py-8">
          <div className="relative mx-auto flex size-[300px] items-center justify-center"><Astrolabe className="absolute inset-0 size-full" /><AgentBot state="idle" size={150} /></div>
          <div className="min-w-0 flex-[1_1_360px]">
            <h1 className="mb-3 max-w-[560px] text-balance font-kufi text-[clamp(30px,4.4vw,44px)] font-semibold leading-[1.45] text-white">{tr('افتح مجلد، وخلّي الـ', 'Open a folder, and let the')}{"\u00a0"}{tr('Agent يشتغل بيه', 'agent work in it')}</h1>
            <p className="mb-5 max-w-xl text-[15px] leading-[1.9] text-ink-muted">{tr('Claude يقرا ملفات مشروعك ويعدّلها ويشغّل أوامره وياك خطوة بخطوة. وللشغل الكبير، شغّل فريق: قائد يقسم المهام وأعضاء يشتغلون سوا.', "Claude reads your project's files, edits them and runs its commands with you, step by step. For bigger work, start a team: a lead splits up the tasks, and the members work together.")}</p>
            {openButton}
          </div>
        </section>
      ) : (
        <header className="grid items-center gap-8 py-4 min-[860px]:grid-cols-[1fr_minmax(0,430px)] min-[860px]:py-0">
          <div>
            <h1 className="mb-3 font-kufi text-[clamp(34px,5vw,54px)] font-semibold leading-[1.4] text-white">{tr('وين نشتغل اليوم؟', 'Where are we working today?')}</h1>
            <p className="mb-6 max-w-[440px] text-[15px] leading-[1.95] text-ink-muted">{tr('اختار مشروع: تشوف محتواه ومشاكله وصرفه، وتنطي مهام للـ Agent أو لفريق.', "Choose a project: see what's in it, its issues and its usage, and give tasks to the agent or to a team.")}</p>
            {openButton}
          </div>
          <System projects={projects.filter((p) => p.exists)} marks={marks} tones={tones} app={app} className="hidden w-full min-[860px]:block" />
        </header>
      )}

      <Active app={app} projects={projects} />

      {projects.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
          {projects.map((p) => <Card key={p.id} project={p} mark={marks.get(p.id)} tone={tones.get(p.id)} app={app} now={now} onRemove={() => setRemoving(p)} />)}
        </ul>
      )}
      {!data && (error ? <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error.message}</p> : <div className="flex justify-center py-16"><Nucleus state="running" size={34} /></div>)}
      {data && <section aria-label={tr('ربط Codex', 'Connect Codex')} className="max-w-[430px] rounded-[20px] surface p-2.5"><CodexLink /></section>}
      {data && <Suggestions list={data.suggestions} now={now} />}

      {picking && <FolderPicker onClose={() => setPicking(false)} />}
      {removing && <RemoveProject project={removing} onClose={() => setRemoving(null)} />}
      </main>
    </div>
  );
}
