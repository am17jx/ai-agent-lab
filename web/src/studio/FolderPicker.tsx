// اختيار مجلد المشروع. المتصفح ما يعطي المسار الكامل لمجلد يختاره المستخدم، فنتصفح المجلدات من السيرفر
import { ChevronRight, CornerDownLeft, Folder, FolderCode, FolderPlus, HardDrive, House, Lock, Monitor, FileText, Download, Code, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { tr } from './lang';
import { Dialog, IconButton, PromptDialog, attempt, buttons } from './parts';
import { crumbs, showPath } from './paths';
import { invalidate, useQuery } from './query';
import { go } from './route';
import { useStored } from './storage';
import { PLACES } from './text';
import type { FolderListing, Place, Places, Project } from './types';

const ICONS: Record<Place['kind'], LucideIcon> = { home: House, desktop: Monitor, documents: FileText, downloads: Download, code: Code, drive: HardDrive };
const MANY = 14; // فوق هذا العدد يبين حقل التصفية

// يفتح المجلد كمشروع ويروح له. undefined: فشل، والسبب انعرض
export async function openFolder(path: string): Promise<Project | undefined> {
  const project = await attempt(api.openProject(path));
  if (!project) return undefined;
  invalidate((key) => key === urls.projects || key === urls.project(project.id));
  go({ page: 'project', pid: project.id });
  return project;
}

export function FolderPicker({ onClose }: { onClose: () => void }) {
  const places = useQuery<Places>(urls.places);
  const [last, setLast] = useStored('folder', '');
  const [wanted, setWanted] = useState(last);
  const start = places.data?.places.find((p) => p.kind === 'desktop') ?? places.data?.places[0];
  const path = wanted || start?.path || '';
  const { data, error, loading } = useQuery<FolderListing>(path ? urls.folder(path) : null);
  const [shown, setShown] = useState<FolderListing | null>(null); // آخر مجلد انفتح: يبقى ظاهر لحد ما يوصل الجاي، وإذا المسار غلط
  const [typed, setTyped] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [naming, setNaming] = useState(false);
  const [opening, setOpening] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const trailBar = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!data) return;
    setShown(data);
    setFilter('');
    list.current?.scrollTo({ top: 0 });
  }, [data]);
  // مسار طويل: آخره هو المهم، فيبين هو مو أوله
  useEffect(() => {
    trailBar.current?.scrollTo({ left: trailBar.current.scrollWidth });
  }, [shown]);
  // المجلد المحفوظ من المرة الفاتت ممكن انحذف: نرجع لنقطة البداية
  useEffect(() => {
    if (error && !shown && wanted === last) setWanted('');
  }, [error, shown, wanted, last]);

  const enter = (next: string) => {
    setTyped(null);
    setWanted(next);
  };
  const open = async (folder: string, parent?: string) => {
    setOpening(true);
    const project = await openFolder(folder);
    setOpening(false);
    if (!project) return;
    if (parent) setLast(parent);
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (typed?.trim()) enter(typed.trim());
  };

  const folders = shown?.folders.filter((f) => f.name.toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
  const trail = shown ? crumbs(shown.path) : [];
  const place = (p: Place) => {
    const Icon = ICONS[p.kind];
    const on = shown?.path.toLowerCase() === p.path.toLowerCase();
    return (
      <li key={p.path}>
        <button type="button" title={showPath(p.path)} onClick={() => enter(p.path)} className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-start text-[13px] transition-colors ${on ? 'bg-cerulean/15 text-white' : 'text-ink-muted hover:bg-raised hover:text-ink'}`}>
          <Icon size={15} className="shrink-0 text-ink-subtle" />
          {p.kind === 'drive' || p.kind === 'code' ? <bdi dir="ltr">{p.name}</bdi> : PLACES[p.kind]}
        </button>
      </li>
    );
  };

  return (
    <Dialog title={tr('افتح مجلد مشروع', 'Open a project folder')} note={tr('اختار مجلد المشروع نفسه. فتحه ما يغيّر بيه شي.', "Choose the project folder itself. Opening it doesn't change anything in it.")} onClose={onClose} className="max-w-3xl">
      <form onSubmit={submit} className="px-6 pb-3">
        <div className="flex items-center gap-1 rounded-xl border border-line-strong bg-jet pe-1 ps-3 focus-within:border-sky">
          <input
            dir="ltr"
            aria-label={tr('مسار المجلد', 'Folder path')}
            placeholder={tr('الصق مسار المجلد هنا', 'Paste the folder path here')}
            spellCheck={false}
            value={typed ?? showPath(shown?.path ?? path)}
            onChange={(e) => setTyped(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 bg-transparent py-2 font-mono text-[13px] outline-none placeholder:text-end placeholder:font-sans placeholder:text-ink-subtle"
          />
          <button type="submit" aria-label={tr('روح لهذا المسار', 'Go to this path')} title={tr('روح لهذا المسار (Enter)', 'Go to this path (Enter)')} className="flex size-8 items-center justify-center rounded-lg text-ink-subtle hover:bg-raised hover:text-ink"><CornerDownLeft size={15} /></button>
        </div>
        {error && <p role="alert" className="mt-2 text-[13px] text-danger wrap-anywhere">{error.message}</p>}
      </form>

      <div className="flex min-h-0 flex-1 flex-col border-y border-line sm:h-[420px] sm:flex-initial sm:flex-row">
        <nav aria-label={tr('أماكن', 'Places')} className="shrink-0 overflow-auto border-line p-2 max-sm:border-b sm:w-[184px] sm:border-e">
          <ul className="flex gap-1 sm:flex-col">
            {places.data?.places.map(place)}
            {places.data && <li aria-hidden className="m-1.5 shrink-0 border-line max-sm:border-e sm:border-t" />}
            {places.data?.drives.map(place)}
          </ul>
        </nav>
        <div className="flex min-h-[240px] min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1 px-3 pt-2">
            <nav ref={trailBar} aria-label={tr('مسار المجلد', 'Folder path')} dir="ltr" className="flex min-w-0 flex-1 items-center overflow-x-auto py-1 text-[13px] [scrollbar-width:none]">
              {trail.map((c, i) => (
                <span key={c.path} className="flex shrink-0 items-center">
                  {i > 0 && <ChevronRight size={12} className="text-ink-subtle/60" />}
                  <button type="button" onClick={() => enter(c.path)} aria-current={i === trail.length - 1 ? 'page' : undefined} className={`max-w-40 truncate rounded-md px-1.5 py-0.5 hover:bg-raised ${i === trail.length - 1 ? 'text-ink' : 'text-ink-subtle'}`}>{c.name}</button>
                </span>
              ))}
            </nav>
            {shown && <IconButton small label={tr('مجلد جديد هنا', 'New folder here')} onClick={() => setNaming(true)}><FolderPlus size={15} /></IconButton>}
          </div>
          {shown && shown.folders.length > MANY && (
            <input type="text" dir={dirOf(filter)} value={filter} aria-label={tr('صفّي المجلدات', 'Filter folders')} placeholder={tr('صفّي بالاسم', 'Filter by name')} onChange={(e) => setFilter(e.target.value)} className="mx-3 mt-1.5 rounded-lg border border-line bg-jet px-3 py-1.5 text-[13px] placeholder:text-ink-subtle focus:border-cerulean focus:outline-none" />
          )}
          <ul ref={list} aria-busy={loading} className={`min-h-0 flex-1 overflow-y-auto p-2 transition-opacity ${loading && shown ? 'opacity-60' : ''}`}>
            {folders.map((f) => (
              <li key={f.path} className="group/folder relative">
                <button type="button" disabled={f.locked} onClick={() => enter(f.path)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] pe-24 text-start text-[13.5px] text-ink-muted transition-colors enabled:hover:bg-raised enabled:hover:text-ink disabled:opacity-40">
                  {f.locked ? <Lock size={15} className="shrink-0" /> : f.project ? <FolderCode size={16} className="shrink-0 text-sky" /> : <Folder size={16} className="shrink-0 text-ink-subtle" />}
                  <bdi dir={dirOf(f.name)} className={`truncate ${f.project ? 'text-ink' : ''}`}>{f.name}</bdi>
                </button>
                {!f.locked && (
                  <button type="button" disabled={opening} onClick={() => open(f.path, shown!.path)} aria-label={tr(`افتح ${f.name} كمشروع`, `Open ${f.name} as a project`)} className={`absolute inset-y-1 end-1.5 rounded-md px-3 text-xs transition ${f.project ? 'bg-cerulean/25 text-sky-light hover:bg-cerulean/45' : 'bg-line-strong text-ink opacity-0 hover:bg-line-bold focus-visible:opacity-100 group-hover/folder:opacity-100 pointer-coarse:opacity-100'}`}>{tr('افتحه', 'Open')}</button>
                )}
              </li>
            ))}
            {shown && !folders.length && <li className="px-3 py-10 text-center text-[13px] text-ink-subtle">{filter ? tr('ما في مجلد بهذا الاسم', 'No folder with this name') : tr('ما في مجلدات داخله', 'No folders inside')}</li>}
            {shown?.truncated && <li className="px-3 py-2 text-xs text-ink-subtle">{tr('المجلدات هواي، وهذي أولها بس. الصق المسار فوق إذا ما لقيته.', "There are many folders, and these are only the first. Paste the path above if you don't see yours.")}</li>}
            {!shown && loading && <li className="px-3 py-10 text-center text-[13px] text-ink-subtle">{tr('يقرا المجلدات…', 'Reading folders…')}</li>}
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-6 py-4">
        <p className="min-w-0 flex-1 truncate text-[13px] text-ink-subtle">{tr('المجلد المفتوح: ', 'Open folder: ')}<bdi className="text-ink">{shown?.name ?? '…'}</bdi></p>
        <button type="button" disabled={!shown || opening} onClick={() => open(shown!.path, shown!.parent ?? undefined)} className={shown?.project ? buttons.primary : buttons.outline}>{tr('افتح هذا المجلد كمشروع', 'Open this folder as a project')}</button>
      </div>
      {naming && shown && (
        <PromptDialog
          title={tr('مجلد جديد', 'New folder')}
          label={tr(`اسم المجلد داخل ${shown.name}`, `Name of the folder inside ${shown.name}`)}
          action={tr('سوّيه', 'Create')}
          maxLength={100}
          onClose={() => setNaming(false)}
          onSubmit={async (name) => {
            const made = await attempt(api.createFolder(shown.path, name));
            if (made) {
              invalidate((key) => key === urls.folder(shown.path));
              enter(made.path);
            }
            return made;
          }}
        />
      )}
    </Dialog>
  );
}
