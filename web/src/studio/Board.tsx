// لوحة مهام الفريق: كل مهمة ومنو صاحبها، وشنو تنتظر، وشنو طلع منها
import { Check, ChevronDown, Circle, Pause } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Peek } from './Code';
import { dirOf } from './direction';
import { duration } from './format';
import { tr } from './lang';
import { Markdown } from './Markdown';
import { Nucleus, useNow } from './parts';
import { TASKS } from './text';
import type { TaskStatus, TeamTask } from './types';

const BAR: Record<TaskStatus, string> = { completed: 'bg-sky', in_progress: 'animate-pulse bg-cerulean', blocked: 'bg-amber', pending: 'bg-line-bold' };

// live: الفريق شغال. وهو متوقف، المهمة «الشغالة» واقفة هم
function Mark({ status, live }: { status: TaskStatus; live: boolean }) {
  if (status === 'completed') return <Check size={15} className="text-sky" />;
  if (status === 'in_progress') return <Nucleus state={live ? 'running' : 'idle'} size={17} />;
  return status === 'blocked' ? <Pause size={14} className="text-amber" /> : <Circle size={10} className="text-line-bold" />;
}

function Elapsed({ since }: { since: number }) {
  const now = useNow(1000);
  return <>{duration(Math.max(0, Math.floor((now - since) / 1000) * 1000))}</>;
}

function Row({ task, live, waitsFor }: { task: TeamTask; live: boolean; waitsFor: string[] }) {
  const [open, setOpen] = useState(false);
  const { id, title, details, owner, status, result, startedAt, finishedAt } = task;
  let side: ReactNode = TASKS[status];
  if (status === 'in_progress') side = live && startedAt ? <Elapsed since={startedAt} /> : tr('توقفت بالنص', 'Stopped midway');
  else if (status === 'completed' && startedAt && finishedAt) side = duration(finishedAt - startedAt);
  else if (status === 'pending' && waitsFor.length) side = <>{tr('بعد ', 'After ')}<bdi dir="ltr" className="font-mono">{waitsFor.join(', ')}</bdi></>;
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-raised/60">
        <span className="flex size-[18px] shrink-0 items-center justify-center"><Mark status={status} live={live} /><span className="sr-only">{TASKS[status]}</span></span>
        <span className="min-w-0 flex-1">
          <span dir={dirOf(title)} className={`block truncate text-page text-[13.5px] ${status === 'completed' ? 'text-ink-muted' : 'text-ink'}`}>{title}</span>
          <span className="mt-px flex items-center gap-2 text-xs text-ink-subtle">
            <bdi dir="ltr" className="font-mono text-[11px]">{id}</bdi>
            <bdi className="min-w-0 truncate">{owner}</bdi>
          </span>
        </span>
        <span className={`shrink-0 text-xs tabular-nums ${status === 'blocked' ? 'text-amber' : status === 'in_progress' && live ? 'text-sky' : 'text-ink-subtle'}`}>{side}</span>
        <ChevronDown size={14} className={`shrink-0 text-ink-subtle transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-4 ps-[47px]">
          {result && <Part title={status === 'blocked' ? tr('ليش معلّقة', "Why it's on hold") : tr('شنو طلع منها', 'What came out of it')}><Markdown text={result} className="text-sm" /></Part>}
          {details && <Part title={tr('المطلوب', 'The task')}><Peek height={result ? 110 : 260}><Markdown text={details} className="note" /></Peek></Part>}
          {!result && !details && <p className="text-xs text-ink-subtle">{tr('بدون تفاصيل.', 'No details.')}</p>}
        </div>
      )}
    </li>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-1 text-xs text-sky">{title}</h3>
    {children}
  </section>
);

export function Board({ tasks, live }: { tasks: TeamTask[]; live: boolean }) {
  const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.id));
  return (
    <section aria-label={tr('المهام', 'Tasks')} className="overflow-hidden rounded-[18px] surface">
      <header className="flex items-center gap-3 px-4 py-3">
        <h2 className="text-[14px] font-semibold">{tr('المهام', 'Tasks')}</h2>
        {tasks.length > 0 && (
          <>
            <bdi dir="ltr" className="text-xs tabular-nums text-ink-subtle">{done.size}/{tasks.length}</bdi>
            <span aria-hidden className="ms-auto flex w-[min(40%,220px)] gap-[3px]">
              {tasks.map((t) => <span key={t.id} className={`h-1 min-w-px flex-1 rounded-full ${BAR[t.status]}`} />)}
            </span>
          </>
        )}
      </header>
      {tasks.length ? (
        <ul className="border-t border-line">{tasks.map((t) => <Row key={t.id} task={t} live={live} waitsFor={t.dependsOn.filter((d) => !done.has(d))} />)}</ul>
      ) : <p className="border-t border-line px-4 py-6 text-center text-[13px] leading-relaxed text-ink-subtle">{live ? tr('القائد يفهم المطلوب ويقسمه. المهام تبين هنا أول ما يوزعها.', "The lead works out what's needed and splits it up. Tasks show up here as soon as they're assigned.") : tr('ما انوزعت مهام.', 'No tasks were assigned.')}</p>}
    </section>
  );
}
