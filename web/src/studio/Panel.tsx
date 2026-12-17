// اللوحة الجانبية: التغييرات (مثل git diff)، والملفات المفتوحة
import { AtSign, ChevronDown, Eye, FileCode2, GitBranch, SquareArrowOutUpRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { urls } from './client';
import { DiffView, FileCode, Peek } from './Code';
import { addToDraft, mention } from './drafts';
import { editedFiles } from './edits';
import { useFiles } from './files';
import { NOUNS, bytes, count } from './format';
import { DOWN_TO_FORWARD } from './Forward';
import { DIR, tr } from './lang';
import { useChat } from './live';
import { Markdown } from './Markdown';
import { useDiffNotes } from './Notes';
import { CopyButton, Delta, IconButton, PathText } from './parts';
import { baseName, type FileRef } from './paths';
import { useQuery } from './query';
import { CHANGES } from './text';
import type { Changes, ChangedFile, FileContent, FileDiff } from './types';

export interface OpenFile extends FileRef {
  tick: number; // كل طلب فتح جديد: التمرير للسطر ينعاد
}

const Note = ({ children }: { children: ReactNode }) => <p className="px-5 py-8 text-center text-[13px] leading-relaxed text-ink-subtle">{children}</p>;

// ---- ملف ----
function FileView({ pid, file, draftKey }: { pid: string; file: OpenFile; draftKey: string }) {
  const copy = useFiles()?.copy;
  const { data, error } = useQuery<FileContent>(urls.file(pid, file.path, copy));
  const isMarkdown = /\.(?:md|markdown|mdx)$/i.test(file.path);
  const canPreview = isMarkdown || data?.image === true;
  const [preview, setPreview] = useState(true);
  const showPreview = canPreview && preview && !file.line;
  const asCode = data?.kind === 'text' && !showPreview; // حاوية التمرير من اليسار، وإلا الملف ينفتح على آخر السطر
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-line px-2 py-1">
        {canPreview && <IconButton small label={showPreview ? tr('اعرض الكود', 'Show source') : tr('اعرضه مرتب', 'Show formatted')} onClick={() => setPreview(!showPreview)}>{showPreview ? <FileCode2 size={14} /> : <Eye size={14} />}</IconButton>}
        <IconButton small label={tr('ضيفه للرسالة', 'Add to message')} onClick={() => addToDraft(draftKey, mention(file.path))}><AtSign size={14} /></IconButton>
        <CopyButton text={file.path} label={tr('انسخ المسار', 'Copy path')} />
        {data && <span className="text-[11px] text-ink-subtle"><bdi dir="ltr">{bytes(data.size)}</bdi></span>}
        <span className="flex min-w-0 flex-1 justify-end px-1 text-ink-muted"><PathText path={file.path} className="text-[11.5px]" /></span>
      </div>
      <div dir={asCode ? 'ltr' : undefined} className="min-h-0 flex-1 overflow-auto">
        {!data ? <Note>{error ? error.message : tr('يفتح الملف…', 'Opening the file…')}</Note> : (
          <>
            {(data.kind === 'image' || (data.image && showPreview)) && (
              <div className="flex min-h-full items-center justify-center bg-[repeating-conic-gradient(var(--color-raised)_0_25%,var(--color-panel)_0_50%)] bg-size-[20px_20px] p-6">
                <img src={urls.image(pid, file.path, String(data.modifiedAt), copy)} alt={data.name} className="max-h-full max-w-full" />
              </div>
            )}
            {data.kind === 'binary' && <Note>{tr('هذا الملف مو نص، فما ينعرض هنا.', "This file isn't text, so it can't be shown here.")}</Note>}
            {data.kind === 'text' && isMarkdown && showPreview && <div className="px-6 py-5"><Markdown text={data.text ?? ''} /></div>}
            {asCode && (data.text ? <FileCode text={data.text} path={file.path} line={file.line} tick={file.tick} /> : <Note>{tr('الملف فاضي.', 'The file is empty.')}</Note>)}
            {data.truncated && <p dir={DIR} className="sticky start-0 border-t border-line px-5 py-3 text-xs text-ink-subtle">{tr('الملف كبير، والمعروض أول نص ميغا منه.', 'The file is large. Only its first half megabyte is shown.')}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ---- التغييرات ----
// lead: قبل الاسم (مثل مربع اختيار). below: يبقى ظاهر حتى والفرق مسدود
export function ChangeRow({ file, children, lead, below, tools, defaultOpen = false, canOpen = true }: { file: ChangedFile; children: ReactNode; lead?: ReactNode; tools?: ReactNode; below?: ReactNode; defaultOpen?: boolean; canOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const files = useFiles()!;
  const { letter, name, className } = CHANGES[file.status];
  return (
    <li className="border-b border-line">
      <div className="group/change sticky top-0 z-[1] flex items-center gap-1 bg-panel pe-2 hover:bg-raised/60">
        {lead}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 py-2 ps-3 text-start">
          <ChevronDown size={13} className={`shrink-0 text-ink-subtle transition-transform ${open ? '' : DOWN_TO_FORWARD}`} />
          <abbr title={name} className={`w-3 shrink-0 text-center font-mono text-[11px] no-underline ${className}`}>{letter}</abbr>
          <PathText path={file.path} className={`text-ink ${file.status === 'deleted' ? 'line-through opacity-60' : ''}`} />
        </button>
        {tools}
        <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover/change:opacity-100 pointer-coarse:opacity-100">
          {canOpen && file.status !== 'deleted' && <IconButton small label={tr('افتح الملف', 'Open file')} onClick={() => files.open({ path: file.path })}><SquareArrowOutUpRight size={13} /></IconButton>}
        </span>
        <Delta added={file.added} removed={file.removed} />
      </div>
      {below}
      {open && <div className="bg-jet">{children}</div>}
    </li>
  );
}

export function GitDiff({ pid, path, copy }: { pid: string; path: string; copy?: string | null }) {
  const { data, error } = useQuery<FileDiff>(urls.diff(pid, path, copy));
  const notes = useDiffNotes(path); // بصفحة المراجعة بس
  if (!data) return <p className="px-4 py-3 text-xs text-ink-subtle">{error ? error.message : tr('يجيب الفرق…', 'Getting the diff…')}</p>;
  if (data.binary) return <p className="px-4 py-3 text-xs text-ink-subtle">{tr('ملف مو نصي، فما ينعرض فرقه.', "Not a text file, so there's no diff to show.")}</p>;
  return <DiffView hunks={data.hunks} path={path} truncated={data.truncated} {...notes} />;
}

// تعديلات الـ Agent بهاي المحادثة: لمشروع بدون git
function ChatEdits({ pid, chat, why }: { pid: string; chat: string | null; why: string }) {
  const { state } = useChat(pid, chat);
  const items = state?.items;
  const edits = useMemo(() => editedFiles(items ?? []).filter((f) => f.inside), [items]);
  if (!edits.length) return <Note>{why}{tr('، فتبين هنا تعديلات الـ Agent بالمحادثة المفتوحة بس. وبعدها ما عدّل شي.', ", so only the agent's edits in the open chat are shown here. It hasn't edited anything yet.")}</Note>;
  return (
    <>
      <p className="border-b border-line px-4 py-2 text-xs leading-relaxed text-ink-subtle">{why}{tr('، فهذي تعديلات الـ Agent بهاي المحادثة بس.', ", so these are only the agent's edits in this chat.")}</p>
      <ul>{edits.map(({ file, edits: list }) => (
        <ChangeRow key={file.path} file={file} defaultOpen={edits.length === 1}>
          {list.map((e) => <div key={e.id} className="border-b border-dashed border-line-strong last:border-b-0"><Peek height={400}><DiffView hunks={e.view.hunks ?? []} path={file.path} truncated={e.view.truncated} /></Peek></div>)}
        </ChangeRow>
      ))}</ul>
    </>
  );
}

function ChangesView({ pid, changes, error, chat }: { pid: string; changes?: Changes; error: Error | null; chat: string | null }) {
  if (!changes) return <Note>{error ? error.message : tr('يقرا التغييرات…', 'Reading changes…')}</Note>;
  if (!changes.repo) return <ChatEdits pid={pid} chat={chat} why={changes.untrusted ? tr('إعدادات git بهذا المشروع تحتاج موافقتك أول (من إعدادات المشروع)', "This project's git settings need your approval first (in project settings)") : tr('هذا المجلد مو بـ git', "This folder isn't a git repository")} />;
  const { files, branch, ahead = 0, behind = 0 } = changes;
  const copy = useFiles()?.copy;
  const sum = (key: 'added' | 'removed') => files.reduce((n, f) => n + (f[key] ?? 0), 0);
  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4 py-2 text-xs text-ink-subtle">
        {copy ? <span className="truncate text-sky-light">{tr('نسخة معزولة', 'Isolated copy')}</span> : <span className="flex min-w-0 items-center gap-1.5"><GitBranch size={13} className="shrink-0" /><bdi dir="ltr" className="truncate font-mono text-ink-muted">{branch ?? tr('بدون فرع', 'No branch')}</bdi></span>}
        {(ahead > 0 || behind > 0) && <bdi dir="ltr" title={tr('commits بعدها ما انرفعت أو ما انسحبت', 'Commits not pushed or pulled yet')}>{ahead > 0 && `↑${ahead} `}{behind > 0 && `↓${behind}`}</bdi>}
        <span className="flex-1" />
        {files.length > 0 && <><span>{count(files.length, NOUNS.file)}</span><Delta added={sum('added')} removed={sum('removed')} /></>}
      </div>
      {files.length ? <ul>{files.map((f) => <ChangeRow key={f.path} file={f} defaultOpen={files.length === 1}><GitDiff pid={pid} path={f.path} copy={copy} /></ChangeRow>)}</ul> : <Note>{copy ? tr('ما في شي ينتظر الدمج بهاي النسخة.', 'Nothing in this copy is waiting to be merged.') : tr('ما في تغييرات بعد آخر commit.', 'No changes since the last commit.')}</Note>}
    </>
  );
}

// ---- اللوحة ----
export interface PanelState {
  tabs: OpenFile[];
  active: string; // 'changes' أو مسار ملف
}

export function Panel({ pid, state, changes, changesError, chat, draftKey, onChange, onClose }: {
  pid: string;
  state: PanelState;
  changes?: Changes;
  changesError: Error | null;
  chat: string | null; // المحادثة المفتوحة
  draftKey: string;
  onChange: (state: PanelState) => void;
  onClose: () => void;
}) {
  const { tabs, active } = state;
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs.length]);
  const closeTab = (path: string) => {
    const at = tabs.findIndex((t) => t.path === path);
    const rest = tabs.filter((t) => t.path !== path);
    onChange({ tabs: rest, active: active === path ? rest[Math.min(at, rest.length - 1)]?.path ?? 'changes' : active });
  };
  const file = tabs.find((t) => t.path === active);
  const tab = (on: boolean) => `flex h-8 shrink-0 items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors ${on ? 'bg-raised text-white' : 'text-ink-subtle hover:text-ink'}`;
  return (
    <section aria-label={tr('التغييرات والملفات', 'Changes and files')} className="flex min-w-0 flex-1 flex-col bg-panel">
      <div className="flex h-[52px] shrink-0 items-center gap-1 border-b border-line ps-2 pe-2">
        <div ref={strip} role="tablist" aria-label={tr('المفتوح', 'Open')} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          <button type="button" role="tab" aria-selected={!file} onClick={() => onChange({ tabs, active: 'changes' })} className={tab(!file)}>
            {tr('التغييرات', 'Changes')}{changes?.files.length ? <span className="rounded-full bg-cerulean/25 px-1.5 text-[11px] tabular-nums text-sky-light">{changes.files.length}</span> : null}
          </button>
          {tabs.map((t) => (
            <span key={t.path} className={`${tab(t === file)} pe-1`} onAuxClick={(e) => e.button === 1 && closeTab(t.path)}>
              <button type="button" role="tab" aria-selected={t === file} title={t.path} onClick={() => onChange({ tabs, active: t.path })}><bdi dir="ltr">{baseName(t.path)}</bdi></button>
              <button type="button" aria-label={tr(`سد ${baseName(t.path)}`, `Close ${baseName(t.path)}`)} onClick={() => closeTab(t.path)} className="flex size-5 items-center justify-center rounded text-ink-subtle hover:bg-line-strong hover:text-ink"><X size={12} /></button>
            </span>
          ))}
        </div>
        <IconButton label={tr('سد اللوحة', 'Close panel')} onClick={onClose}><X size={16} /></IconButton>
      </div>
      {file ? <FileView key={file.path} pid={pid} file={file} draftKey={draftKey} /> : <div className="min-h-0 flex-1 overflow-y-auto"><ChangesView pid={pid} changes={changes} error={changesError} chat={chat} /></div>}
    </section>
  );
}
