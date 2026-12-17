// عناصر المحادثة: رسائل المستخدم والفريق، والتنبيهات، ونهاية كل جولة، والسطر الحي بالأخير
import { ChevronUp, Clock, CornerUpLeft, History, ImageOff, RotateCw, TriangleAlert, Undo2 } from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { useChatContext } from './chatContext';
import { urls } from './client';
import { Output, Peek } from './Code';
import { dirOf } from './direction';
import { EditedFiles } from './EditedFiles';
import { useFiles } from './files';
import { clock, duration, fullTime, tokens } from './format';
import { groupItems, lastPrompt, type Block } from './group';
import { Guard } from './Guard';
import { tr } from './lang';
import { useApp } from './live';
import { Markdown } from './Markdown';
import { CopyButton, IconButton, Lines, Nucleus, PathText, useNow } from './parts';
import { fileRef } from './paths';
import { StepList } from './Steps';
import { noticeText, personName, turnError } from './text';
import { liveLabel } from './toolText';
import type { ChatState, CompactItem, Item, NoticeItem, TeamItem, TurnItem, UserItem } from './types';

// ---- رسالة المستخدم ----
const MENTION = /(?<=^|[\s(«])@(?:"([^"\n]+)"|([^\s@"]+))/gu;

// النص مثل ما انكتب، بس الأمر بالأول وملفات المشروع يبينون
function UserText({ text }: { text: string }) {
  const files = useFiles();
  const show = (line: string, index: number): ReactNode => {
    const command = index === 0 ? /^\/[\w:-]+(?=\s|$)/.exec(line)?.[0] ?? '' : '';
    const parts: ReactNode[] = [];
    let at = command.length;
    for (const match of line.matchAll(MENTION)) {
      const ref = files && fileRef(match[1] ?? match[2], files.root);
      if (!ref) continue;
      parts.push(line.slice(at, match.index), <button key={match.index} type="button" dir="ltr" onClick={() => files.open(ref)} title={tr('افتح الملف', 'Open file')} className="code-chip text-sky-light hover:border-sky">{match[0]}</button>);
      at = match.index + match[0].length;
    }
    parts.push(line.slice(at));
    return <>{command && <bdi dir="ltr" className="code-chip text-rose-light">{command}</bdi>}{parts}</>;
  };
  return <Lines text={text} className="text-[15px] leading-[1.85]" show={show} />;
}

function SentImage({ uuid, index }: { uuid: string; index: number }) {
  const { pid, cid } = useChatContext()!;
  const [failed, setFailed] = useState(false);
  if (failed) return <span title={tr('الصورة ما عادت موجودة', 'The image no longer exists')} className="flex size-16 items-center justify-center rounded-lg border border-line text-ink-subtle"><ImageOff size={16} /></span>;
  const src = urls.sentImage(pid, cid, uuid, index);
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="block">
      <img src={src} alt={tr(`صورة ${index + 1}`, `Image ${index + 1}`)} loading="lazy" onError={() => setFailed(true)} className="max-h-44 max-w-full rounded-lg border border-line object-contain" />
    </a>
  );
}

const HoverBar = ({ children }: { children: ReactNode }) => (
  <div className="flex h-7 items-center gap-0.5 text-xs text-ink-subtle opacity-0 transition-opacity focus-within:opacity-100 group-hover/msg:opacity-100 pointer-coarse:opacity-100">{children}</div>
);

const UserMessage = memo(function UserMessage({ item }: { item: UserItem }) {
  const { busy, undo, rewrite, resend } = useChatContext()!;
  return (
    <article className="group/msg flex flex-col items-end gap-1 pt-3" aria-label={tr('رسالتك', 'Your message')}>
      <div className={`min-w-0 max-w-[88%] rounded-[18px] rounded-ee-md border px-4 py-2.5 ${item.failed ? 'border-danger/40 bg-danger/5' : 'border-line-strong bg-raised'} ${item.queued ? 'opacity-70' : ''}`}>
        {item.images > 0 && <div className="mb-2 flex flex-wrap gap-2 pt-1">{Array.from({ length: item.images }, (_, i) => <SentImage key={i} uuid={item.uuid} index={i} />)}</div>}
        {item.text && <Peek height={230}><UserText text={item.text} /></Peek>}
      </div>
      {item.queued && <p className="flex items-center gap-1.5 text-xs text-ink-subtle"><Clock size={12} />{tr(' تنتظر: توصله بين خطوة وخطوة', ' Waiting: it gets this between steps')}</p>}
      {item.failed && (
        <p className="flex items-center gap-2 text-xs text-danger">
          {tr('ما وصلت', 'Not delivered')}
          {resend && <button type="button" onClick={() => resend(item)} className="flex items-center gap-1 text-ink-muted underline decoration-line-bold underline-offset-4 hover:text-ink"><RotateCw size={11} />{tr(' أرسلها من جديد', ' Send again')}</button>}
        </p>
      )}
      {item.local && <p className="text-xs text-ink-subtle">{tr('جواب هذا الأمر ينعرض وقتها بس، وما ينحفظ', "The answer to this command is shown only at the time, and isn't saved")}</p>}
      {!item.queued && !item.failed && (
        <HoverBar>
          <time title={fullTime(item.at)} className="px-1">{clock(item.at)}</time>
          {item.text && <CopyButton text={item.text} label={tr('انسخ الرسالة', 'Copy message')} />}
          {undo && !item.local && <IconButton small label={tr('رجّع الملفات لقبل هاي الرسالة', 'Restore files to before this message')} disabled={busy} onClick={() => undo(item)}><Undo2 size={14} /></IconButton>}
          {rewrite && !item.local && <IconButton small label={tr('اكتبها بشكل ثاني بمحادثة جديدة', 'Rewrite it in a new chat')} onClick={() => rewrite(item)}><CornerUpLeft size={14} /></IconButton>}
        </HoverBar>
      )}
    </article>
  );
});

// ---- رسالة من الفريق (بمحادثة العضو) ----
const TeamMessage = memo(function TeamMessage({ item }: { item: TeamItem }) {
  return (
    <div className={`space-y-2 pt-2 ${item.queued ? 'opacity-70' : ''}`}>
      {item.messages.map((m, i) => (
        <article key={i} className="rounded-[18px] rounded-ss-md border border-sky-deep bg-sky-night/60 px-4 py-3">
          <p className="mb-1 flex items-center gap-2 text-xs text-sky"><bdi>{personName(m.from)}</bdi><time className="text-ink-subtle">{clock(item.at)}</time>{item.queued && <span className="text-ink-subtle">{tr('· تنتظر دورها', '· waiting its turn')}</span>}</p>
          <Peek height={200}><Markdown text={m.text} className="text-sm" /></Peek>
        </article>
      ))}
    </div>
  );
});

// ---- تنبيهات ----
const LEVEL = { info: 'border-line text-ink-muted', warn: 'border-amber/35 text-amber', error: 'border-danger/40 text-danger' };

function Notice({ item }: { item: NoticeItem }) {
  const limits = useApp()?.limits;
  const { text, detail } = noticeText(item, limits);
  if (item.code === 'output') return <div className="overflow-hidden rounded-xl border border-line bg-panel"><Peek height={320}><Output text={text} /></Peek></div>;
  return (
    <div role={item.level === 'error' ? 'alert' : undefined} className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13.5px] leading-relaxed ${LEVEL[item.level]}`}>
      {item.code === 'rewound' ? <History size={15} className="mt-1 shrink-0" /> : item.level !== 'info' && <TriangleAlert size={15} className="mt-1 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p dir={dirOf(text)} className="wrap-anywhere">{text}</p>
        {item.files && <ul className="mt-1.5 space-y-0.5 text-ink-muted">{item.files.map((f) => <li key={f} className="flex"><PathText path={f} /></li>)}</ul>}
        {detail && <details className="mt-1 text-xs text-ink-subtle"><summary className="cursor-pointer">{tr('التفاصيل', 'Details')}</summary><p dir={dirOf(detail)} className="mt-1 whitespace-pre-wrap font-mono wrap-anywhere">{detail}</p></details>}
      </div>
    </div>
  );
}

const CompactLine = ({ item }: { item: CompactItem }) => (
  <div className="flex items-center gap-3 py-2 text-xs text-ink-subtle">
    <span className="h-px flex-1 bg-line-strong" />
    <span>{tr('تلخّص اللي قبل', 'Earlier messages were summarized')}{item.auto ? tr(' لأن الذاكرة قربت تمتلي', ' because the memory was almost full') : ''}{item.before ? <> · <bdi dir="ltr">{tokens(item.before)}{item.after ? ` → ${tokens(item.after)}` : ''}</bdi></> : ''}</span>
    <span className="h-px flex-1 bg-line-strong" />
  </div>
);

// ---- نهاية الجولة ----
function TurnEnd({ item, answer, children }: { item: TurnItem; answer: string; children: ReactNode }) {
  return (
    <>
      {!item.ok && !item.stopped && (
        <div role="alert" className="rounded-xl border border-danger/40 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-danger">
          {turnError(item)}
          {item.error && <details className="mt-1 text-xs text-ink-subtle"><summary className="cursor-pointer">{tr('التفاصيل', 'Details')}</summary><p dir={dirOf(item.error)} className="mt-1 whitespace-pre-wrap font-mono wrap-anywhere">{item.error}</p></details>}
        </div>
      )}
      {children}
      <div className="flex min-h-7 flex-wrap items-center gap-x-1 text-xs text-ink-subtle">
        {answer && <CopyButton text={answer} label={tr('انسخ الجواب', 'Copy answer')} />}
        <span className="px-1">{item.stopped ? tr('وقّفته', 'You stopped it') : item.ok ? tr('خلص', 'Done') : tr('وقف', 'Stopped')}{item.ms ? ` ${item.stopped || !item.ok ? tr('بعد', 'after') : tr('بـ', 'in')} ${duration(item.ms)}` : ''}</span>
      </div>
    </>
  );
}

// ---- السطر الحي ----
export function LiveRow({ state }: { state: ChatState }) {
  const now = useNow(1000);
  const since = lastPrompt(state.items)?.at;
  return (
    <div role="status" className="flex items-center gap-3 py-2 text-[13.5px] text-ink-muted">
      <Nucleus state={state.status === 'waiting' ? 'waiting' : 'running'} size={21} />
      <span className="min-w-0 truncate">{liveLabel(state, now)}</span>
      {since && now - since > 3000 && <span aria-hidden className="shrink-0 text-xs tabular-nums text-ink-subtle">{duration(Math.floor((now - since) / 1000) * 1000)}</span>}
    </div>
  );
}

// ---- المحادثة كاملة ----
const PAGE = 60;

function BlockView({ block, kids, answer, latest }: { block: Block; kids: Map<string, Item[]>; answer: string; latest: boolean }) {
  const { showChanges } = useChatContext()!;
  switch (block.type) {
    case 'user':
      return <UserMessage item={block.item} />;
    case 'team':
      return <TeamMessage item={block.item} />;
    case 'steps':
      return <StepList steps={block.steps} kids={kids} />;
    case 'text':
      return (
        <>
          <Markdown text={block.item.text} live={block.item.streaming} />
          {answer && <div className="mt-1 flex"><CopyButton text={answer} label={tr('انسخ الجواب', 'Copy answer')} /></div>}
        </>
      );
    case 'notice':
      return <Notice item={block.item} />;
    case 'compact':
      return <CompactLine item={block.item} />;
    case 'turn':
      return <TurnEnd item={block.item} answer={answer}><EditedFiles files={block.files} latest={latest} onAll={showChanges} /></TurnEnd>;
    case 'files':
      return <EditedFiles files={block.files} latest={latest} onAll={showChanges} />;
  }
}

// آخر جواب بكل جولة إله زر نسخ: وية سطر النهاية، أو تحته إذا المحادثة من التاريخ (ما بيها أسطر نهاية)
function answers(blocks: Block[], busy: boolean): Map<string, string> {
  const found = new Map<string, string>();
  let last: Extract<Block, { type: 'text' }> | null = null;
  for (const b of blocks) {
    if (b.type === 'text') last = b;
    else if (b.type === 'turn' || b.type === 'user' || b.type === 'team') {
      if (last) found.set(b.type === 'turn' ? b.id : last.id, last.item.text);
      last = null;
    }
  }
  if (last && !busy) found.set(last.id, last.item.text);
  return found;
}

export const Transcript = memo(function Transcript({ items, busy }: { items: Item[]; busy: boolean }) {
  const { blocks, children } = useMemo(() => {
    const grouped = groupItems(items);
    // آخر جولة من التاريخ. إذا بعدها تشتغل، الملفات تبين لما تخلص
    if (grouped.rest.length && !busy) grouped.blocks.push({ type: 'files', id: `files:${grouped.rest[0].edits[0].id}`, files: grouped.rest });
    return grouped;
  }, [items, busy]);
  const latest = useMemo(() => blocks.findLast((b) => (b.type === 'turn' || b.type === 'files') && b.files.length > 0)?.id, [blocks]);
  const copyable = useMemo(() => answers(blocks, busy), [blocks, busy]);
  // محادثة طويلة: آخر جزء أول، والأقدم عند الطلب
  const [start, setStart] = useState(() => Math.max(0, blocks.length - PAGE));
  const from = start < blocks.length ? start : 0;
  return (
    <div className="space-y-4">
      {from > 0 && (
        <button type="button" onClick={() => setStart(Math.max(0, from - PAGE))} className="mx-auto flex items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-xs text-ink-muted transition-colors hover:border-line-bold hover:text-ink"><ChevronUp size={13} />{tr(' اعرض الأقدم', ' Show older')}</button>
      )}
      {(from ? blocks.slice(from) : blocks).map((b) => <div key={b.id}><Guard small watch={b}><BlockView block={b} kids={children} answer={copyable.get(b.id) ?? ''} latest={b.id === latest} /></Guard></div>)}
    </div>
  );
});
