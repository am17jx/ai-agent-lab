// ملفات المشروع بالقائمة الجانبية: مجلد مجلد (ينطلب لما ينفتح)، والمتغيّر معلّم بحرفه مثل git
import { File, Folder, FolderOpen, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { addToDraft, mention } from './drafts';
import { useFiles } from './files';
import { FORWARD_TO_DOWN, Forward } from './Forward';
import { BACK_KEY, FORWARD_KEY, tr } from './lang';
import { IconButton, MenuItem, MenuList, PathText, Popover, toast } from './parts';
import { dirName } from './paths';
import { useQuery } from './query';
import { CHANGES } from './text';
import type { Changes, ChangedFile, DirListing } from './types';

const opened = new Map<string, Set<string>>(); // مشروع ← المجلدات المفتوحة، تبقى وإحنا ننتقل بين الشاشات

const onDragStart = (e: DragEvent, path: string) => {
  e.dataTransfer.setData('application/x-agent-lab-path', path);
  e.dataTransfer.setData('text/plain', path);
  e.dataTransfer.effectAllowed = 'copy';
};

function Letter({ file }: { file: ChangedFile }) {
  const { letter, name, className } = CHANGES[file.status];
  return <abbr title={name} className={`shrink-0 font-mono text-[11px] no-underline ${className}`}>{letter}</abbr>;
}

function FileMenu({ path, draftKey }: { path: string; draftKey: string }) {
  const copy = () => navigator.clipboard.writeText(path).then(() => toast(tr('انتسخ المسار', 'Path copied'), 'info'), () => toast(tr('المتصفح ما سمح بالنسخ', "The browser didn't allow copying")));
  return (
    <Popover
      align="end"
      trigger={(props) => (
        <button type="button" {...props} tabIndex={-1} aria-label={tr(`خيارات ${path}`, `Options for ${path}`)} className="hidden size-6 shrink-0 items-center justify-center rounded-md text-ink-subtle hover:bg-line-strong hover:text-ink group-hover/node:flex aria-expanded:flex">⋯</button>
      )}
    >
      {(close) => (
        <MenuList label={tr('خيارات الملف', 'File options')}>
          <MenuItem onClick={() => { close(); addToDraft(draftKey, mention(path)); }}>{tr('ضيفه للرسالة', 'Add to message')}</MenuItem>
          <MenuItem onClick={() => { close(); copy(); }}>{tr('انسخ المسار', 'Copy path')}</MenuItem>
        </MenuList>
      )}
    </Popover>
  );
}

// الأسهم تتنقل بالشجرة: فوق وتحت بين الظاهر، والسهم لقدام يفتح ولورا يسد
function onTreeKey(e: KeyboardEvent<HTMLElement>) {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"] > div > button:first-child')];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at === -1) return;
  const item = rows[at].closest('[role="treeitem"]')!;
  const expanded = item.getAttribute('aria-expanded');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') rows[at + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  else if (e.key === FORWARD_KEY && expanded === 'false') rows[at].click();
  else if (e.key === BACK_KEY && expanded === 'true') rows[at].click();
  else if (e.key === BACK_KEY) (item.parentElement?.closest('[role="treeitem"]')?.querySelector('button') as HTMLElement | null)?.focus();
  else return;
  e.preventDefault();
}

interface TreeProps {
  pid: string;
  draftKey: string;
  open: Set<string>;
  toggle: (path: string) => void;
  changed: Map<string, ChangedFile>;
  dirty: Set<string>; // مجلدات بيها شي متغيّر
  active?: string;
}

function Entries({ path, depth, ...tree }: TreeProps & { path: string; depth: number }) {
  const { pid, draftKey, open, toggle, changed, dirty, active } = tree;
  const files = useFiles()!;
  const { data, error, loading } = useQuery<DirListing>(urls.dir(pid, path, files.copy));
  const pad = { paddingInlineStart: 8 + depth * 14 };
  if (!data) return error ? <li style={pad} className="py-1 text-xs text-danger">{error.message}</li> : loading ? <li style={pad} className="py-1 text-xs text-ink-subtle">…</li> : null;
  if (!data.entries.length) return <li style={pad} className="py-1 ps-2 text-xs text-ink-subtle">{tr('فاضي', 'Empty')}</li>;
  return (
    <>
      {data.entries.map((entry) => {
        const expanded = entry.dir && open.has(entry.path);
        const change = changed.get(entry.path);
        const color = change ? CHANGES[change.status].className : dirty.has(entry.path) ? 'text-sky' : entry.muted ? 'text-ink-subtle/50' : 'text-ink-muted';
        return (
          <li key={entry.path} role="treeitem" aria-expanded={entry.dir ? expanded : undefined} aria-selected={active === entry.path}>
            <div className={`group/node flex items-center rounded-lg pe-1.5 transition-colors ${active === entry.path ? 'bg-cerulean/15' : 'hover:bg-raised'}`}>
              <button
                type="button"
                draggable
                onDragStart={(e) => onDragStart(e, entry.path)}
                onClick={() => (entry.dir ? toggle(entry.path) : files.open({ path: entry.path }))}
                style={pad}
                className={`flex h-[27px] min-w-0 flex-1 items-center gap-1.5 text-start text-[13px] ${color}`}
              >
                {entry.dir ? (
                  <>
                    <Forward size={12} className={`shrink-0 text-ink-subtle transition-transform ${expanded ? FORWARD_TO_DOWN : ''}`} />
                    {expanded ? <FolderOpen size={14} className="shrink-0 text-sky/80" /> : <Folder size={14} className="shrink-0 text-sky/60" />}
                  </>
                ) : <File size={13} className="ms-[18px] shrink-0 opacity-50" />}
                <bdi dir="ltr" className="truncate">{entry.name}</bdi>
              </button>
              {!entry.dir && <FileMenu path={entry.path} draftKey={draftKey} />}
              {change ? <Letter file={change} /> : entry.dir && dirty.has(entry.path) && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-sky/60" />}
            </div>
            {expanded && <ul role="group"><Entries path={entry.path} depth={depth + 1} {...tree} /></ul>}
          </li>
        );
      })}
      {data.truncated && <li style={pad} className="py-1 text-xs text-ink-subtle">{tr('المجلد كبير، وهذا أوله بس. استخدم البحث.', 'This folder is large, and this is only the start of it. Use search.')}</li>}
    </>
  );
}

export function FileTree({ pid, changes, active, draftKey }: { pid: string; changes?: Changes; active?: string; draftKey: string }) {
  const files = useFiles()!;
  const [open, setOpen] = useState(() => opened.get(pid) ?? new Set<string>());
  const [query, setQuery] = useState('');
  const toggle = (path: string) => {
    const next = new Set(open);
    if (!next.delete(path)) next.add(path);
    opened.set(pid, next);
    setOpen(next);
  };
  const { changed, dirty } = useMemo(() => {
    const changed = new Map(changes?.files.map((f) => [f.path, f]));
    const dirty = new Set<string>();
    for (const path of changed.keys()) for (let dir = dirName(path); dir; dir = dirName(dir)) dirty.add(dir);
    return { changed, dirty };
  }, [changes]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative mx-3 mb-2">
        <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
        <input
          type="text"
          dir={dirOf(query)}
          value={query}
          aria-label={tr('دوّر ملف', 'Find a file')}
          placeholder={tr('دوّر ملف', 'Find a file')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          className="w-full rounded-xl border border-line bg-jet py-1.5 pe-8 ps-9 text-[13px] placeholder:text-ink-subtle focus:border-cerulean focus:outline-none"
        />
        {query && <span className="absolute end-1 top-1/2 -translate-y-1/2"><IconButton small label={tr('امسح البحث', 'Clear search')} onClick={() => setQuery('')}><X size={13} /></IconButton></span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {query.trim() ? <Results pid={pid} query={query.trim()} changed={changed} active={active} open={(path) => files.open({ path })} /> : (
          <ul role="tree" aria-label={tr('ملفات المشروع', 'Project files')} onKeyDown={onTreeKey}><Entries path="" depth={0} {...{ pid, draftKey, open, toggle, changed, dirty, active }} /></ul>
        )}
      </div>
    </div>
  );
}

function Results({ pid, query, changed, active, open }: { pid: string; query: string; changed: Map<string, ChangedFile>; active?: string; open: (path: string) => void }) {
  const copy = useFiles()?.copy;
  const wanted = useDeferredValue(query);
  const [found, setFound] = useState<{ query: string; files: string[]; error?: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => api.search(pid, wanted, controller.signal, copy).then(
      (files) => setFound({ query: wanted, files }),
      (err) => !controller.signal.aborted && setFound({ query: wanted, files: [], error: err.message })
    ), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pid, wanted, copy]);
  if (!found) return <p className="px-2 py-1 text-xs text-ink-subtle">{tr('يدوّر…', 'Searching…')}</p>;
  if (!found.files.length) return <p className="px-2 py-1 text-xs text-ink-subtle">{found.error ?? tr(`ما في ملف اسمه «${found.query}»`, `No file called “${found.query}”`)}</p>;
  return (
    <ul>
      {found.files.map((path) => (
        <li key={path}>
          <button type="button" draggable onDragStart={(e) => onDragStart(e, path)} onClick={() => open(path)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-ink-muted transition-colors ${active === path ? 'bg-cerulean/15' : 'hover:bg-raised hover:text-ink'}`}>
            <span className="flex min-w-0 flex-1"><PathText path={path} /></span>
            {changed.has(path) && <Letter file={changed.get(path)!} />}
          </button>
        </li>
      ))}
    </ul>
  );
}
