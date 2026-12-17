// خطوات الـ Agent بين جواب وجواب: كل أداة سطر واحد ينفتح على تفاصيله، والتعديلات تبين فرقها مباشرة
import {
  Bot, ChevronDown, CircleAlert, FilePen, FilePlus2, FileText, Globe, Hourglass, Map as MapIcon, MessageCircleQuestion, Plug, Search, Sparkles,
  SquareTerminal, Users, Wrench, type LucideIcon,
} from 'lucide-react';
import { memo, useState, type ReactNode } from 'react';
import { useChatContext } from './chatContext';
import { urls } from './client';
import { DiffView, Output, Peek } from './Code';
import { dirOf } from './direction';
import { useFiles } from './files';
import { NOUNS, count, duration, tokens } from './format';
import { DOWN_TO_FORWARD } from './Forward';
import { groupItems, sameSteps, type Step } from './group';
import { tr } from './lang';
import { Markdown } from './Markdown';
import { CopyButton, Delta, Lines, Nucleus, PathText } from './parts';
import { shortCommand } from './paths';
import { useQuery } from './query';
import { quietLine, toolLine } from './toolText';
import type { Item, TextItem, ToolItem, ToolKind } from './types';

const ICONS: Record<ToolKind, LucideIcon> = {
  read: FileText, edit: FilePen, command: SquareTerminal, search: Search, web: Globe, agent: Bot, question: MessageCircleQuestion,
  plan: MapIcon, plan_start: MapIcon, skill: Sparkles, background: Hourglass, team: Users, issues: CircleAlert, mcp: Plug, other: Wrench,
};

const isBusy = (item: ToolItem) => item.status === 'running' || item.status === 'preparing' || item.inBackground === true;
const FAILED: Partial<Record<ToolItem['status'], string>> = { error: tr('فشل', 'Failed'), denied: tr('انرفض', 'Denied'), stopped: tr('توقف', 'Stopped') };

// ---- الإطار المشترك لكل سطر ----
function Row({ icon: Icon, busy = false, tone = '', children, body, open, onToggle, onClick, title }: {
  icon: LucideIcon;
  busy?: boolean;
  tone?: string;
  children: ReactNode;
  body?: ReactNode;
  open?: boolean;
  onToggle?: () => void; // ينفتح على تفاصيله
  onClick?: () => void; // أو يسوي شي ثاني (مثل يفتح ملف)
  title?: string;
}) {
  const inner = (
    <>
      <span className="relative z-[1] flex size-5 shrink-0 items-center justify-center bg-jet">
        {busy ? <Nucleus state="running" size={17} /> : <Icon size={15} strokeWidth={1.8} className={tone || 'text-ink-subtle'} />}
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">{children}</span>
      {onToggle && <ChevronDown size={14} aria-hidden className={`shrink-0 text-ink-subtle transition ${open ? '' : `${DOWN_TO_FORWARD} opacity-0 group-hover/row:opacity-100`}`} />}
    </>
  );
  const shape = 'group/row flex w-full items-center gap-2.5 rounded-lg py-1 pe-2 text-start text-[13px] text-ink-muted';
  const act = onClick ?? onToggle;
  return (
    <li>
      {act ? (
        <button type="button" onClick={act} title={title} aria-expanded={onToggle ? open : undefined} className={`${shape} transition-colors hover:bg-raised/60 hover:text-ink`}>{inner}</button>
      ) : (
        <div className={shape}>{inner}</div>
      )}
      {open && body && <div className="mb-2 ms-[30px] mt-1">{body}</div>}
    </li>
  );
}

const Frame = ({ children }: { children: ReactNode }) => <div className="overflow-hidden rounded-xl border border-line bg-panel">{children}</div>;

// ---- تفاصيل كل أداة ----
function CommandBody({ item }: { item: ToolItem }) {
  const { view, result, error, status } = item;
  const output = result?.output || (status === 'error' ? error : '');
  return (
    <Frame>
      <div className="flex items-start gap-1 border-b border-line last:border-b-0">
        <pre dir="ltr" className="order-2 min-w-0 flex-1 whitespace-pre-wrap px-3.5 py-2.5 font-mono text-[12.5px] leading-5 text-ink wrap-anywhere"><span aria-hidden className="select-none text-sky">{view?.shell === 'powershell' ? '> ' : '$ '}</span>{view?.command}</pre>
        <span className="p-1"><CopyButton text={view?.command ?? ''} label={tr('انسخ الأمر', 'Copy command')} /></span>
      </div>
      {output ? <Peek><Output text={output} tone={status === 'error' ? 'error' : undefined} /></Peek>
        : !isBusy(item) && <p className="px-3.5 py-2 text-xs text-ink-subtle">{result?.background ? tr('اشتغل بالخلفية، ومخرجاته مو محفوظة وية المحادثة', "It ran in the background, and its output isn't saved with the chat") : tr('بدون مخرجات', 'No output')}</p>}
    </Frame>
  );
}

function FileList({ files }: { files: string[] }) {
  const open = useFiles();
  return (
    <ul className="py-1.5">
      {files.map((path) => (
        <li key={path}>
          <button type="button" disabled={!open} onClick={() => open?.open({ path })} className="flex w-full px-3.5 py-0.5 text-start text-ink-muted transition-colors enabled:hover:bg-raised/60 enabled:hover:text-ink">
            <PathText path={path} />
          </button>
        </li>
      ))}
    </ul>
  );
}

// آخر كلام الـ agent الفرعي هو نفسه جوابه. الطويل منه ينقص من النص، فالبداية تكفي للمقارنة
const opening = (text = '') => text.trim().slice(0, 300);

function AgentBody({ item, kids }: { item: ToolItem; kids: Item[] }) {
  const chat = useChatContext();
  const id = item.result?.agentId;
  // بالجلسة الحية شغله يوصل وية المحادثة. من التاريخ ينجلب أول ما تنفتح بطاقته
  const past = useQuery<{ items: Item[] }>(!kids.length && id && chat ? urls.agent(chat.pid, chat.cid, id) : null);
  const items = kids.length ? kids : past.data?.items ?? [];
  const { blocks, children } = groupItems(items);
  const answer = item.result?.text;
  return (
    <div className="space-y-3">
      {item.view?.prompt && (
        <Frame><Peek height={96}><Lines text={item.view.prompt} className="px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-muted" /></Peek></Frame>
      )}
      {past.loading && <p className="text-xs text-ink-subtle">{tr('يجيب خطواته…', 'Getting its steps…')}</p>}
      {blocks.map((b) => {
        if (b.type === 'steps') return <StepList key={b.id} steps={b.steps} kids={children} />;
        return b.type === 'text' && opening(b.item.text) !== opening(answer) ? <Markdown key={b.id} text={b.item.text} live={b.item.streaming} className="text-sm" /> : null;
      })}
      {answer && <Frame><Peek height={280}><div className="px-4 py-3"><Markdown text={answer} className="text-sm" /></div></Peek></Frame>}
      {item.error && <Frame><Output text={item.error} tone="error" /></Frame>}
    </div>
  );
}

function Answers({ item }: { item: ToolItem }) {
  const answers = item.result?.answers ?? {};
  return (
    <dl className="space-y-2.5 rounded-xl border border-line bg-panel px-4 py-3 text-[13px]">
      {(item.view?.questions ?? []).map((q) => (
        <div key={q.question}>
          <dt dir={dirOf(q.question)} className="text-page text-ink-subtle">{q.question}</dt>
          <dd dir={dirOf(answers[q.question] ?? '')} className="mt-0.5 text-page text-ink">{answers[q.question] || (item.status === 'denied' ? tr('ما جاوبت', "You didn't answer") : '…')}</dd>
        </div>
      ))}
    </dl>
  );
}

function TextBody({ input, text, tone }: { input?: string; text?: string; tone?: 'error' }) {
  return (
    <Frame>
      {input && <div className="border-b border-line last:border-b-0"><Peek height={120}><Output text={input} /></Peek></div>}
      {text && <Peek><Output text={text} tone={tone} /></Peek>}
    </Frame>
  );
}

// null: ما في شي ينعرض أكثر من السطر نفسه
function bodyOf(item: ToolItem, kids: Item[]): ReactNode {
  const { kind, result = {}, error, status } = item;
  const view = item.view ?? {};
  if (kind === 'command') return view.command ? <CommandBody item={item} /> : null;
  if (kind === 'agent') return <AgentBody item={item} kids={kids} />;
  if (kind === 'question') return <Answers item={item} />;
  if (status === 'denied') return null; // السبب ينعرض تحت السطر
  if (error) return <TextBody input={kind === 'mcp' || kind === 'other' ? String(view.input ?? '') : undefined} text={error} tone="error" />;
  switch (kind) {
    case 'edit':
      return view.hunks?.length ? <Frame><Peek><DiffView hunks={view.hunks} path={view.path ?? ''} truncated={view.truncated} /></Peek></Frame> : null;
    case 'search':
      if (result.files?.length) return <Frame><Peek><FileList files={result.files} /></Peek></Frame>;
      return result.text ? <TextBody text={result.text} /> : null;
    case 'web':
      if (result.links?.length) {
        return (
          <Frame>
            <ul className="py-1.5">
              {result.links.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="block px-3.5 py-1 transition-colors hover:bg-raised/60">
                    <span dir={dirOf(l.title ?? '')} className="block truncate text-page text-[13px] text-ink">{l.title || l.url}</span>
                    <span dir="ltr" className="block truncate text-page font-mono text-[11px] text-ink-subtle">{l.url}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Frame>
        );
      }
      return result.text ? <Frame><Peek><div className="px-4 py-3"><Markdown text={result.text} className="text-sm" /></div></Peek></Frame> : null;
    case 'plan':
      return view.plan ? <Frame><Peek height={320}><div className="px-5 py-4"><Markdown text={view.plan} /></div></Peek></Frame> : null;
    case 'team': {
      const { message, result: report, summary } = (view.input ?? {}) as Record<string, unknown>;
      const text = [message, report, summary].find((t) => typeof t === 'string' && t);
      return text ? <Frame><Peek><div className="px-4 py-3"><Markdown text={text as string} className="text-sm" /></div></Peek></Frame> : null;
    }
    case 'issues': {
      const { details, suggestion } = (view.input ?? {}) as Record<string, unknown>;
      const text = [details, suggestion].filter((t) => typeof t === 'string' && t).join('\n\n');
      return text ? <Frame><Peek><div className="px-4 py-3"><Markdown text={text} className="text-sm" /></div></Peek></Frame> : null;
    }
    case 'mcp':
    case 'other':
    case 'background':
      return view.input || result.text ? <TextBody input={typeof view.input === 'string' ? view.input : undefined} text={result.text} /> : null;
    case 'skill':
      return view.args ? <TextBody input={view.args} /> : null;
    default:
      return null;
  }
}

// اللي ينتظر القرار يبقى مطوي: تفاصيله ببطاقة القرار
const opensAlone = (item: ToolItem) => item.status === 'error' || (item.status === 'done' && (item.kind === 'edit' || item.kind === 'plan' || item.kind === 'question'));

const ToolRow = memo(function ToolRow({ item, kids }: { item: ToolItem; kids: Item[] }) {
  const files = useFiles();
  const [chosen, setChosen] = useState<boolean | null>(null); // null: المستخدم ما لمسه
  const root = files?.root ?? '';
  const line = toolLine(item, root);
  const busy = isBusy(item);
  const failed = FAILED[item.status];
  const body = bodyOf(item, kids);
  const open = chosen ?? opensAlone(item);
  const tone = item.status === 'error' ? 'text-danger' : failed ? 'text-ink-subtle/60' : '';
  const isNew = item.kind === 'edit' && item.view?.change === 'create';
  // القراءة ما إلها تفاصيل: الضغط يفتح الملف نفسه
  const openFile = item.kind === 'read' && line.path && files && !item.error ? () => files.open({ path: line.path!, line: item.view?.from }) : undefined;
  const { progress } = item;
  return (
    <>
      <Row
        icon={isNew ? FilePlus2 : ICONS[item.kind]}
        busy={busy}
        tone={tone}
        body={body}
        open={open}
        onToggle={body && !openFile ? () => setChosen(!open) : undefined}
        onClick={openFile}
        title={openFile && tr('افتح الملف', 'Open file')}
      >
        <span className={`shrink-0 ${failed ? 'line-through decoration-ink-subtle/50' : ''}`}>{line.verb}</span>
        {line.target && (item.kind === 'read' || item.kind === 'edit'
          ? <PathText path={line.target} className="text-ink" />
          : <bdi dir={line.code ? 'ltr' : dirOf(line.target)} className={`min-w-0 truncate ${line.code ? 'font-mono text-[12.5px]' : ''} text-ink`}>{line.target}</bdi>)}
        {item.kind === 'command' && item.view?.title && <bdi dir="ltr" className="hidden min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-subtle sm:block">{shortCommand(item.view.command ?? '', root)}</bdi>}
        {item.kind === 'edit' ? <Delta added={item.view?.added} removed={item.view?.removed} /> : line.detail && <span className="shrink-0 text-xs text-ink-subtle">{line.detail}</span>}
        {busy && progress && (
          <span className="shrink-0 text-xs text-ink-subtle">{[progress.tools && count(progress.tools, NOUNS.step), progress.tokens && tr(`${tokens(progress.tokens)} توكن`, `${tokens(progress.tokens)} tokens`), progress.ms && duration(progress.ms)].filter(Boolean).join(' · ')}</span>
        )}
        {item.inBackground && <span className="shrink-0 rounded-full bg-cerulean/15 px-2 text-[11px] text-sky-light">{tr('بالخلفية', 'In the background')}</span>}
        {failed && <span className={`shrink-0 text-xs ${item.status === 'error' ? 'text-danger' : 'text-ink-subtle'}`}>{failed}</span>}
      </Row>
      {item.status === 'denied' && item.error && <li className="mb-1 ms-[30px] text-[13px] text-ink-subtle">{tr('السبب: ', 'Reason: ')}<bdi className="text-ink-muted">{item.error}</bdi></li>}
    </>
  );
}, (a, b) => a.item === b.item && sameKids(a.kids, b.kids));

const sameKids = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const NO_KIDS: Item[] = [];

function QuietRow({ items }: { items: ToolItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Row
      icon={Search}
      busy={items.some(isBusy)}
      open={open}
      onToggle={() => setOpen(!open)}
      body={<ul className="relative space-y-0.5 before:absolute before:inset-y-3 before:start-[9.5px] before:w-px before:bg-line">{items.map((i) => <ToolRow key={i.id} item={i} kids={NO_KIDS} />)}</ul>}
    >
      <span>{quietLine(items)}</span>
    </Row>
  );
}

function NoteRow({ item }: { item: TextItem }) {
  return (
    <li className="flex gap-2.5 py-1">
      <span aria-hidden className="relative z-[1] mt-2 flex size-5 shrink-0 items-start justify-center bg-jet"><span className="mt-[5px] size-[5px] rounded-full bg-line-bold" /></span>
      <div className="min-w-0 flex-1 text-ink-subtle"><Peek height={120}><Markdown text={item.text} live={item.streaming} className="note" /></Peek></div>
    </li>
  );
}

export const StepList = memo(function StepList({ steps, kids }: { steps: Step[]; kids: Map<string, Item[]> }) {
  return (
    // خط رفيع يربط الخطوات، والأيقونات فوكاه
    <ul className="relative space-y-0.5 before:absolute before:inset-y-3 before:start-[9.5px] before:w-px before:bg-line">
      {steps.map((s) => {
        if (s.type === 'note') return <NoteRow key={s.id} item={s.item} />;
        return s.type === 'quiet' ? <QuietRow key={s.id} items={s.items} /> : <ToolRow key={s.id} item={s.item} kids={kids.get(s.id) ?? NO_KIDS} />;
      })}
    </ul>
  );
}, (a, b) => sameSteps(a.steps, b.steps) && a.steps.every((s) => s.type !== 'tool' || sameKids(a.kids.get(s.id) ?? NO_KIDS, b.kids.get(s.id) ?? NO_KIDS)));
