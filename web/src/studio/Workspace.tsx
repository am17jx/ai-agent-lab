// شاشة المشروع: شريط المشاريع، وجلساته وملفاته، والمحادثة أو الفريق بالوسط، ولوحة التغييرات والملفات
import { FolderX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChatView, draftOf } from './ChatView';
import { CheckSession, ChecksView } from './ChecksView';
import { api, errorCode, urls } from './client';
import { FilesContext } from './files';
import { Guard } from './Guard';
import { IssuesView } from './IssuesView';
import { BACK_KEY, DIR, FORWARD_KEY, tr } from './lang';
import { LayoutContext, type Layout } from './layout';
import { MemberView } from './MemberView';
import { useNewChat } from './NewSession';
import { NotesView } from './NotesView';
import { Overview } from './Overview';
import { Panel, type PanelState } from './Panel';
import { Nucleus, buttons, useMedia } from './parts';
import { showPath, type FileRef } from './paths';
import { ProjectSettings, RemoveProject } from './ProjectSettings';
import { invalidate, useQuery } from './query';
import { Rail } from './Rail';
import { ReportPage, ReportsView } from './ReportsView';
import { formatRoute, go, type Route } from './route';
import { ReviewView } from './ReviewView';
import { RunLog, RunView } from './RunView';
import { Sidebar } from './Sidebar';
import { SkillPage, SkillsView } from './SkillsView';
import { useStored } from './storage';
import { TeamStart } from './TeamStart';
import { TeamView } from './TeamView';
import { Opening } from './TopBar';
import { TrustDialog } from './TrustDialog';
import type { Changes, ChatSummary, CopyInfo, Project, TeamList } from './types';
import { UsageView } from './UsageView';

type ProjectRoute = Extract<Route, { page: 'project' }>;

const NARROW = '(max-width: 819px)'; // الشريط والقائمة يصيرون درج
const TIGHT = '(max-width: 1179px)'; // اللوحة تنفتح فوق المحادثة، مو يمها
const SIDE = 60 + 272; // عرض الشريط والقائمة
const CENTER = 380; // أقل عرض يبقى للمحادثة
const PANEL = { min: 320, max: 900, normal: 440 };
const MAX_TABS = 12;

// اللي يبقى لما المستخدم يروح لمشروع ثاني ويرجع (لحد ما تتحدث الصفحة)
const panels = new Map<string, Record<string, PanelState>>(); // لكل مشروع: المشروع نفسه ('') وكل نسخة معزولة، ملفات كل واحد لوحدها
const EMPTY_PANEL: PanelState = { tabs: [], active: 'changes' };
const postponed = new Set<string>(); // سد نافذة الثقة بدون قرار: ما نلح عليه، ونسأله إذا أرسل رسالة
let ticks = 0;

// جلسة الفحص أو التقرير محادثة، بس مكانها بقسمها
const sessionOf = ({ section, item, session }: ProjectRoute) => (section === 'checks' || (section === 'reports' && session) ? item : undefined);
const draftKeyOf = (route: ProjectRoute) => sessionOf(route) ?? draftOfRoute(route);
const draftOfRoute = ({ pid, chat, team, member }: ProjectRoute) => ( team === 'new' ? `team:new:${pid}` : member ?? team ?? draftOf(pid, chat ?? '', !chat));

export default function Workspace({ route }: { route: ProjectRoute }) {
  const { data: project, error } = useQuery<Project>(urls.project(route.pid));
  return (
    <div className="studio night-glow flex h-dvh overflow-hidden">
      {project?.exists ? <Shell key={project.id} project={project} route={route} /> : (
        <>
          <Rail current={route.pid} />
          {project ? <GoneProject project={project} /> : error ? (
            <Blank title={errorCode(error) === 'PROJECT_NOT_FOUND' ? tr('هذا المشروع مو بالقائمة', "This project isn't on the list") : tr('المشروع ما انفتح', "The project didn't open")} note={error.message}>
              <a href={formatRoute({ page: 'projects' })} className={buttons.outline}>{tr('كل المشاريع', 'All projects')}</a>
            </Blank>
          ) : <div className="flex flex-1 items-center justify-center"><Nucleus state="running" size={34} /></div>}
        </>
      )}
    </div>
  );
}

function Blank({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <FolderX size={34} strokeWidth={1.4} className="text-ink-subtle" />
      <h1 className="text-lg font-semibold">{title}</h1>
      <div className="max-w-md text-sm leading-[1.9] text-ink-subtle">{note}</div>
      <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>
    </main>
  );
}

function GoneProject({ project }: { project: Project }) {
  const [removing, setRemoving] = useState(false);
  return (
    <Blank title={tr('مجلد المشروع ما عاد موجود', 'The project folder no longer exists')} note={<>{tr('ممكن انتقل أو تغيّر اسمه. إذا رجع لمكانه ينفتح عادي.', 'It may have been moved or renamed. If it comes back, it opens normally.')}<br /><bdi dir="ltr" className="font-mono text-xs wrap-anywhere">{showPath(project.path)}</bdi></>}>
      <a href={formatRoute({ page: 'projects' })} className={buttons.outline}>{tr('كل المشاريع', 'All projects')}</a>
      <button type="button" onClick={() => setRemoving(true)} className={buttons.danger}>{tr('شيله من القائمة', 'Remove from the list')}</button>
      {removing && <RemoveProject project={project} onClose={() => setRemoving(false)} />}
    </Blank>
  );
}

// ---- الثقة ----
// askTrust ينتظر قرار المستخدم. ممكن أكثر من مكان ينتظر نفس النافذة
function useTrust(project: Project) {
  const pid = project.id;
  const [asking, setAsking] = useState(() => project.needsTrust && !postponed.has(pid));
  const waiting = useRef<((ok: boolean) => void)[]>([]);
  const ask = useCallback(() => new Promise<boolean>((resolve) => {
    waiting.current.push(resolve);
    invalidate((key) => key === urls.project(pid)); // الإعدادات ممكن تغيّرت من آخر مرة انقرت
    setAsking(true);
  }), [pid]);
  const close = useCallback((ok: boolean) => {
    postponed.add(pid);
    setAsking(false);
    for (const done of waiting.current.splice(0)) done(ok);
  }, [pid]);
  useEffect(() => {
    const list = waiting.current;
    return () => { for (const done of list.splice(0)) done(false); };
  }, []);
  return { asking, ask, close };
}

// النسخة المعزولة اللي تخصها الشاشة المفتوحة: جلسة تشتغل بيها، أو صفحة مراجعتها. null: ملفات المشروع
function useCopy(pid: string, { chat, team, section, item }: ProjectRoute) {
  const chats = useQuery<ChatSummary[]>(urls.chats(pid)).data;
  const teams = useQuery<TeamList>(urls.teams(pid)).data?.teams;
  const id = section ? (section === 'review' && item) || null : team ? teams?.find((t) => t.id === team)?.copy ?? null : chats?.find((c) => c.id === chat)?.copy ?? null;
  const path = useQuery<{ copies: CopyInfo[] }>(id && urls.copies(pid)).data?.copies.find((c) => c.id === id)?.path;
  return { id, path };
}

// ---- الهيكل ----
function Shell({ project, route }: { project: Project; route: ProjectRoute }) {
  const pid = project.id;
  const narrow = useMedia(NARROW);
  const tight = useMedia(TIGHT);
  const [sidebarOn, setSidebarOn] = useStored('sidebar', true);
  const [drawer, setDrawer] = useState(false);
  const [panelOn, setPanelOn] = useStored('panel', false);
  const [overlay, setOverlay] = useState(false); // بالشاشة الضيقة: ما ينحفظ، حتى ما تنفتح الصفحة وهي مغطية المحادثة
  const [width, setWidth] = useStored('panel-width', PANEL.normal);
  const { id: copy, path: copyPath } = useCopy(pid, route);
  const slot = copy ?? '';
  const [allPanels, setAllPanels] = useState<Record<string, PanelState>>(() => panels.get(pid) ?? {});
  const panel = allPanels[slot] ?? EMPTY_PANEL;
  const setPanel = useCallback((next: PanelState | ((now: PanelState) => PanelState)) => {
    setAllPanels((all) => ({ ...all, [slot]: typeof next === 'function' ? next(all[slot] ?? EMPTY_PANEL) : next }));
  }, [slot]);
  const [settings, setSettings] = useState(false);
  const changes = useQuery<Changes>(urls.changes(pid, copy));
  const trust = useTrust(project);
  const newChat = useNewChat(pid, !route.chat && !route.team && !route.section);

  const sidebar = narrow ? drawer : sidebarOn;
  const panelOpen = tight ? overlay : panelOn;
  const setPanelOpen = tight ? setOverlay : setPanelOn;
  const here = formatRoute(route);
  const draftKey = draftKeyOf(route);

  useEffect(() => { panels.set(pid, allPanels); }, [pid, allPanels]);
  useEffect(() => setDrawer(false), [here, narrow]);
  useEffect(() => setOverlay(false), [here]); // راح لجلسة ثانية: يريد يشوفها، مو اللوحة اللي فوقها
  // آخر مرة انفتح: ترتيب صفحة المشاريع
  useEffect(() => {
    api.openProject(project.path).then(() => invalidate((key) => key === urls.projects), () => {});
  }, [project.path]);

  const open = useCallback((ref: FileRef) => {
    const tab = { ...ref, tick: ++ticks };
    setPanel(({ tabs }) => ({
      active: ref.path,
      tabs: tabs.some((t) => t.path === ref.path) ? tabs.map((t) => (t.path === ref.path ? tab : t)) : [...tabs, tab].slice(-MAX_TABS),
    }));
    setDrawer(false);
    setPanelOpen(true);
  }, [setPanel, setPanelOpen]);
  const showChanges = useCallback(() => {
    setPanel((now) => ({ ...now, active: 'changes' }));
    setPanelOpen(true);
  }, [setPanel, setPanelOpen]);

  const changed = changes.data?.repo ? changes.data.files.length : null;
  const { ask } = trust;
  const layout = useMemo<Layout>(() => ({
    sidebar,
    toggleSidebar: () => (narrow ? setDrawer(true) : setSidebarOn(!sidebarOn)),
    panel: panelOpen,
    togglePanel: () => setPanelOpen(!panelOpen),
    showChanges,
    changes: changed,
    askTrust: ask,
  }), [sidebar, narrow, sidebarOn, setSidebarOn, panelOpen, setPanelOpen, showChanges, changed, ask]);
  const files = useMemo(() => ({ pid, copy, root: copyPath ?? project.path, open }), [pid, copy, copyPath, project.path, open]);

  const side = (
    <>
      <Rail current={pid} />
      <Sidebar
        project={project}
        route={route}
        changes={changes.data}
        activeFile={panelOpen && panel.active !== 'changes' ? panel.active : undefined}
        draftKey={draftKey}
        onSettings={() => setSettings(true)}
      />
    </>
  );
  const panelView = (
    <Guard watch={panel.active}><Panel
      pid={pid}
      state={panel}
      changes={changes.data}
      changesError={changes.error}
      chat={route.member ?? route.chat ?? sessionOf(route) ?? (route.team || route.section ? null : newChat.chat)}
      draftKey={draftKey}
      onChange={setPanel}
      onClose={() => setPanelOpen(false)}
    /></Guard>
  );

  return (
    <LayoutContext value={layout}>
      <FilesContext value={files}>
        {narrow ? drawer && <Drawer onClose={() => setDrawer(false)}>{side}</Drawer> : sidebarOn && side}
        <div className="relative flex min-w-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <Guard watch={here}><Center project={project} route={route} newChat={newChat} changes={changes.data} /></Guard>
          </main>
          {panelOpen && tight && <Overlay onClose={() => setOverlay(false)}>{panelView}</Overlay>}
        </div>
        {panelOpen && !tight && (
          <div className="relative flex shrink-0 border-s border-line" style={{ width, maxWidth: `calc(100vw - ${(sidebarOn ? SIDE : 0) + CENTER}px)` }}>
            <Resizer width={width} onResize={setWidth} />
            {panelView}
          </div>
        )}
        {trust.asking && <TrustDialog project={project} onClose={trust.close} />}
        {settings && <ProjectSettings project={project} onAskTrust={ask} onClose={() => setSettings(false)} />}
      </FilesContext>
    </LayoutContext>
  );
}

function Center({ project, route, newChat, changes }: { project: Project; route: ProjectRoute; newChat: ReturnType<typeof useNewChat>; changes?: Changes }) {
  const pid = project.id;
  const { taken } = newChat;
  const cid = route.chat ?? newChat.chat;
  // أول رسالة انرسلت: الرابط يصير رابط المحادثة، ونفس المكوّن يبقى
  const started = useCallback((id: string) => {
    go({ page: 'project', pid, chat: id }, { replace: true });
    taken();
  }, [pid, taken]);

  switch (route.section) {
    case 'checks':
      return route.item ? <CheckSession key={route.item} project={project} id={route.item} /> : <ChecksView project={project} />;
    case 'review':
      return <ReviewView project={project} item={route.item} />;
    case 'issues':
      return <IssuesView project={project} item={route.item} />;
    case 'notes':
      return <NotesView project={project} />;
    case 'reports':
      return route.item ? <ReportPage key={route.item} project={project} id={route.item} session={route.session === true} /> : <ReportsView project={project} />;
    case 'run':
      return route.item ? <RunLog key={route.item} project={project} id={route.item} /> : <RunView project={project} />;
    case 'skills':
      return route.item ? <SkillPage key={route.item} project={project} id={route.item} /> : <SkillsView project={project} />;
    case 'usage':
      return <UsageView project={project} />;
    default:
  }
  if (route.team === 'new') return <TeamStart project={project} />;
  if (route.team) return route.member ? <MemberView key={route.member} project={project} tid={route.team} mid={route.member} /> : <TeamView key={route.team} project={project} tid={route.team} />;
  if (!cid) {
    return (
      <Opening title={project.name} error={newChat.error}>
        <button type="button" onClick={newChat.retry} className={buttons.outline}>{tr('جرّب من جديد', 'Try again')}</button>
      </Opening>
    );
  }
  const isNew = !route.chat;
  return <ChatView key={cid} project={project} cid={cid} isNew={isNew} hero={<Overview project={project} changes={changes} draftKey={draftOf(pid, cid, isNew)} />} onSent={isNew ? started : undefined} />;
}

// ---- الشاشة الضيقة: القائمة درج من أول السطر ----
function Drawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
    ref.current!.focus({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label={tr('المشاريع والجلسات', 'Projects and sessions')}
      onClose={onClose}
      onMouseDown={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="drawer my-0 outline-none me-auto ms-0 h-dvh max-h-none max-w-[calc(100vw-40px)] overflow-hidden bg-transparent p-0 text-ink"
    >
      <div onClick={(e) => (e.target as Element).closest('a') && ref.current?.close()} className="flex h-full">{children}</div>
    </dialog>
  );
}

// ---- الشاشة المتوسطة: اللوحة تنفتح فوق المحادثة، و Esc يسدها ----
function Overlay({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current!.focus({ preventScroll: true }); }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && onClose()}
      className="absolute inset-y-0 end-0 z-20 flex w-[min(620px,100%)] animate-from-left border-s border-line-strong shadow-2xl outline-none"
    >
      {children}
    </div>
  );
}

// ---- عرض اللوحة: بالسحب، أو بالأسهم لما يكون عليه التركيز ----
function Resizer({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const limit = (value: number) => Math.round(Math.max(PANEL.min, Math.min(PANEL.max, value)));
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { left, right } = e.currentTarget.parentElement!.getBoundingClientRect();
    onResize(limit(DIR === 'rtl' ? e.clientX - left : right - e.clientX)); // اللوحة بآخر الشاشة: يسار بالعربي ويمين بالإنكليزي
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === BACK_KEY ? 24 : e.key === FORWARD_KEY ? -24 : 0;
    if (!step) return;
    e.preventDefault();
    onResize(limit(width + step));
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tr('عرض اللوحة', 'Panel width')}
      aria-valuenow={width}
      aria-valuemin={PANEL.min}
      aria-valuemax={PANEL.max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResize(PANEL.normal)}
      className="absolute inset-y-0 -start-[5px] z-10 w-[9px] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:start-1 after:w-px after:bg-transparent after:transition-colors hover:after:bg-cerulean focus-visible:after:w-0.5 focus-visible:after:bg-sky active:after:bg-sky"
    />
  );
}
