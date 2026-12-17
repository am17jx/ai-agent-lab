// هيكل أي محادثة (عادية، أو عضو فريق): الكلام يتمرر فوق ويلحق الجديد، والقرارات ومربع الكتابة ثابتين تحت
import { Check, ChevronDown, Circle, Hourglass, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Composer, type OutgoingMessage } from './Composer';
import { dirOf } from './direction';
import { useFollow } from './follow';
import { LiveRow, Transcript } from './Items';
import { tr } from './lang';
import { GoEnd, Nucleus } from './parts';
import { RequestDock } from './Requests';
import type { AgentTask, ChatState, Decision, RequestCard } from './types';

// ---- قائمة مهام الـ Agent ----
function TaskStrip({ tasks, busy }: { tasks: AgentTask[]; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const done = tasks.filter((t) => t.status === 'completed').length;
  if (!tasks.length || (done === tasks.length && !busy)) return null;
  const now = tasks.find((t) => t.status === 'in_progress');
  return (
    <div className="rounded-[14px] border border-line bg-panel text-[13px]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-3.5 py-2 text-start">
        <span className="shrink-0 tabular-nums text-sky"><bdi dir="ltr">{done}/{tasks.length}</bdi></span>
        <span dir={dirOf(now?.title ?? '')} className="min-w-0 flex-1 truncate text-page text-ink-muted">{now?.title ?? (done === tasks.length ? tr('كل المهام خلصت', 'All tasks done') : tr('المهام', 'Tasks'))}</span>
        <span aria-hidden className="flex w-24 shrink-0 gap-[3px] overflow-hidden">
          {tasks.slice(0, 24).map((t) => <span key={t.id} className={`h-1 flex-1 rounded-full ${t.status === 'completed' ? 'bg-sky' : t.status === 'in_progress' ? 'animate-pulse bg-cerulean' : 'bg-line-bold'}`} />)}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-ink-subtle transition-transform ${open ? '' : 'rotate-180'}`} />
      </button>
      {open && (
        <ul className="max-h-56 space-y-1 overflow-y-auto border-t border-line px-3.5 py-2.5">
          {tasks.map((t) => (
            <li key={t.id} className={`flex items-start gap-2.5 leading-6 ${t.status === 'completed' ? 'text-ink-subtle' : 'text-ink'}`}>
              <span className="mt-1 flex size-4 shrink-0 items-center justify-center">
                {t.status === 'completed' ? <Check size={14} className="text-sky" /> : t.status === 'in_progress' ? <Nucleus state="running" size={15} /> : <Circle size={10} className="text-line-bold" />}
              </span>
              <span dir={dirOf(t.title)} className="min-w-0 flex-1 text-page wrap-anywhere">{t.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BackgroundStrip({ list, onStop }: { list: ChatState['background']; onStop?: (id: string) => void }) {
  if (!list.length) return null;
  return (
    <ul aria-label={tr('شغال بالخلفية', 'Running in the background')} className="flex flex-wrap gap-2">
      {list.map((t) => (
        <li key={t.id} className="flex max-w-full items-center gap-2 rounded-full border border-sky-deep bg-sky-night py-1 pe-1.5 ps-3 text-xs text-sky-light">
          <Hourglass size={12} className="shrink-0" />
          <bdi className="truncate">{t.title || tr('شغل بالخلفية', 'Background work')}</bdi>
          {onStop && <button type="button" aria-label={tr(`وقّف: ${t.title}`, `Stop: ${t.title}`)} title={tr('وقّفه', 'Stop it')} onClick={() => onStop(t.id)} className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-subtle hover:bg-raised hover:text-danger"><X size={12} /></button>}
        </li>
      ))}
    </ul>
  );
}

type ComposerProps = Parameters<typeof Composer>[0];

export function Conversation({ state, empty, above, composer, onSend, onDecide, onStopBackground }: {
  state: ChatState;
  empty?: ReactNode; // بدل المحادثة وهي فاضية
  above?: ReactNode; // فوق أول رسالة
  composer: Omit<ComposerProps, 'onSend'>;
  onSend: (message: OutgoingMessage) => Promise<boolean>;
  onDecide: (card: RequestCard, decision: Decision) => Promise<unknown>;
  onStopBackground?: (id: string) => void;
}) {
  const busy = state.status !== 'idle';
  const blank = !state.items.length && !busy;
  const { scroller, content, away, goEnd } = useFollow(busy, blank);
  const send = (message: OutgoingMessage) => {
    const sent = onSend(message);
    goEnd();
    return sent;
  };
  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} tabIndex={-1} className="h-full overflow-y-auto overscroll-contain outline-none">
          <div ref={content} className={`mx-auto w-full max-w-[820px] px-5 ${blank ? 'flex min-h-full flex-col justify-center py-8' : 'pb-8 pt-5'}`}>
            {above}
            {blank ? empty : <Transcript items={state.items} busy={busy} />}
            {busy && <LiveRow state={state} />}
            {state.error && !busy && <Ended detail={state.error.text} />}
          </div>
        </div>
        {away && !blank && <GoEnd onClick={goEnd} />}
      </div>
      <div className="mx-auto w-full max-w-[820px] space-y-2.5 px-5 pb-4">
        <RequestDock requests={state.requests} onDecide={onDecide} />
        <BackgroundStrip list={state.background} onStop={onStopBackground} />
        <TaskStrip tasks={state.tasks} busy={busy} />
        <Composer {...composer} onSend={send} />
      </div>
    </>
  );
}

function Ended({ detail }: { detail: string }) {
  return (
    <div role="alert" className="mt-4 rounded-xl border border-danger/40 px-3.5 py-2.5 text-[13.5px] text-danger">
      {tr('جلسة Claude انسدت فجأة. أرسل رسالة وتكمل من نفس المكان.', 'The Claude session closed unexpectedly. Send a message and it picks up where it left off.')}
      {detail && <details className="mt-1 text-xs text-ink-subtle"><summary className="cursor-pointer">{tr('التفاصيل', 'Details')}</summary><pre dir="ltr" className="mt-1 whitespace-pre-wrap font-mono wrap-anywhere">{detail}</pre></details>}
    </div>
  );
}
