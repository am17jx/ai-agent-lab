// عمود الكلام: شنو يگولون لبعض، وشنو يگول القائد للمستخدم، والأحداث بين الرسائل
import { memo, useMemo } from 'react';
import { Peek } from './Code';
import { dirOf } from './direction';
import { useFollow } from './follow';
import { clock, fullTime } from './format';
import { ForwardArrow } from './Forward';
import { tr } from './lang';
import { Markdown } from './Markdown';
import { CopyButton, GoEnd, Lines, Nucleus } from './parts';
import { feedOf, type FeedEvent, type FeedMessage } from './teamFeed';
import { LEAD_NAME, personName } from './text';
import type { TeamState } from './types';

const Time = ({ at }: { at: number }) => <time title={fullTime(at)} className="shrink-0 text-[11px] text-ink-subtle">{clock(at)}</time>;

const Message = memo(function Message({ message }: { message: FeedMessage }) {
  const { from, to, text, at } = message;
  // كلام المستخدم: على جهة لوحده، مثل المحادثة
  if (from === 'user') {
    return (
      <article aria-label={tr('رسالتك', 'Your message')} className="flex flex-col items-end gap-1">
        <div className="min-w-0 max-w-[92%] rounded-[18px] rounded-ee-md border border-line-strong bg-raised px-4 py-2.5">
          <Peek height={190}><Lines text={text} className="text-[14px] leading-[1.85]" /></Peek>
        </div>
        <p className="flex items-center gap-2 px-1 text-xs text-ink-subtle">{to !== 'lead' && <span>{tr('إلى ', 'To ')}<bdi className="text-ink-muted">{personName(to)}</bdi></span>}<Time at={at} /></p>
      </article>
    );
  }
  // كلام القائد للمستخدم: جواب كامل
  if (to === 'user') {
    return (
      <article aria-label={tr(`${personName(from)} يكلمك`, `${personName(from)} is talking to you`)} className="group/msg">
        <p className="mb-1 flex items-center gap-2 text-xs"><bdi className="font-medium text-sky">{personName(from)}</bdi><Time at={at} /><span className="ms-auto opacity-0 transition-opacity focus-within:opacity-100 group-hover/msg:opacity-100 pointer-coarse:opacity-100"><CopyButton text={text} /></span></p>
        <Markdown text={text} className="text-sm" />
      </article>
    );
  }
  // بين الأعضاء: أصغر، والطويل مطوي
  return (
    <article className="rounded-[14px] surface px-3.5 py-2.5">
      <p className="mb-1 flex min-w-0 items-center gap-1.5 text-xs text-ink-subtle">
        <bdi className="truncate font-medium text-ink-muted">{personName(from)}</bdi>
        <ForwardArrow size={12} className="shrink-0" aria-label={tr('إلى', 'to')} />
        <bdi className="truncate">{personName(to)}</bdi>
        <span className="ms-auto"><Time at={at} /></span>
      </p>
      <Peek height={96}><Markdown text={text} className="note" /></Peek>
    </article>
  );
});

const DOT: Record<FeedEvent['tone'], string> = { plain: 'bg-line-bold', good: 'bg-sky', warn: 'bg-amber' };

const Events = memo(function Events({ list }: { list: FeedEvent[] }) {
  return (
    <ul className="relative space-y-1.5 ps-5 text-[12.5px] leading-relaxed text-ink-subtle before:absolute before:inset-y-2 before:start-[5px] before:w-px before:bg-line-strong">
      {list.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className={`absolute -start-[18px] top-[7px] size-[7px] rounded-full ring-4 ring-jet ${DOT[e.tone]}`} />
          <span className={e.tone === 'warn' ? 'text-amber' : ''}>
            {e.who && <><bdi className="text-ink-muted">{e.who}</bdi> </>}
            {e.text} <bdi className={e.who ? 'text-ink-muted' : ''}>{e.target}</bdi>
          </span>
          {e.detail && <p dir={dirOf(e.detail)} className="mt-0.5 line-clamp-3 text-xs wrap-anywhere" title={e.detail}>{e.detail}</p>}
        </li>
      ))}
    </ul>
  );
});

// منو يشتغل هسه
function Working({ state }: { state: TeamState }) {
  const names = state.members.filter((m) => m.status === 'working').map((m) => (m.lead ? LEAD_NAME : m.name));
  if (!names.length) return null;
  return (
    <p role="status" className="flex items-center gap-2.5 text-[13px] text-ink-muted">
      <Nucleus state="running" size={18} />
      <span className="min-w-0 truncate"><bdi>{names.join(tr('، ', ', '))}</bdi> {names.length > 1 ? tr('يشتغلون', 'are working') : tr('يشتغل', 'is working')}</span>
    </p>
  );
}

export function Feed({ state }: { state: TeamState }) {
  const { goal, createdAt, log } = state;
  const blocks = useMemo(() => feedOf(goal, createdAt, log), [goal, createdAt, log]);
  const { scroller, content, away, goEnd } = useFollow(state.status === 'running');
  return (
    <section aria-label={tr('كلام الفريق', 'Team conversation')} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scroller} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none">
        <div ref={content} className="space-y-4 px-5 py-5">
          {blocks.map((b) => <div key={b.id}>{b.type === 'message' ? <Message message={b} /> : <Events list={b.list} />}</div>)}
          <Working state={state} />
        </div>
      </div>
      {away && <GoEnd onClick={goEnd} />}
    </section>
  );
}
