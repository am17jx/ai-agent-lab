// سجل الفريق ← اللي ينعرض بعمود الكلام: الرسائل كاملة، والأحداث اللي بينها أسطر قصيرة مجموعة سوا
import { NOUNS, count } from './format';
import { tr } from './lang';
import { LEAD_NAME, personName } from './text';
import type { TeamLog, TeamStatus } from './types';

export interface FeedMessage {
  type: 'message';
  id: string;
  at: number;
  from: string;
  to: string;
  text: string;
}

export interface FeedEvent {
  id: string;
  at: number;
  tone: 'plain' | 'good' | 'warn';
  who: string; // فاضي: الحدث يخص الفريق كله
  text: string;
  target: string; // عنوان مهمة، أو دور، أو أسماء
  detail: string;
}

export type FeedBlock = FeedMessage | { type: 'events'; id: string; list: FeedEvent[] };

type EventText = Pick<FeedEvent, 'text'> & Partial<FeedEvent>;

const STATUS: Record<TeamStatus, EventText> = {
  running: { text: tr('الفريق رجع للشغل', 'The team is back at work') },
  paused: { text: tr('الفريق توقف وينتظرك', 'The team paused and is waiting for you'), tone: 'warn' },
  stopped: { text: tr('أوقفت الفريق', 'You stopped the team') },
  done: { text: tr('الفريق خلص', 'The team finished'), tone: 'good' },
};

const name = (entry: TeamLog) => personName(entry.from ?? '');

function eventOf(entry: TeamLog): EventText {
  const task = entry.title ?? entry.task ?? '';
  switch (entry.kind) {
    case 'joined':
      return { who: name(entry), text: tr('انضم للفريق:', 'joined the team:'), target: entry.text };
    case 'stopped':
      return { who: LEAD_NAME, text: tr('وقّف', 'stopped'), target: name(entry), detail: entry.text };
    case 'status':
      return STATUS[entry.status as TeamStatus];
    default:
  }
  switch (entry.status) {
    case 'in_progress':
      return { who: name(entry), text: tr('بدا بـ', 'started'), target: task };
    case 'completed':
      return { who: name(entry), text: tr('خلّص', 'finished'), target: task, tone: 'good' }; // النتيجة موجودة بالمهمة نفسها
    case 'blocked':
      return { who: name(entry), text: tr('علّق', 'put on hold'), target: task, tone: 'warn', detail: entry.text };
    default:
      return { who: name(entry), text: tr('رجعتله مهمة:', 'got a task back:'), target: task };
  }
}

export function feedOf(goal: string, createdAt: number, log: TeamLog[]): FeedBlock[] {
  // أول رسالة هي الهدف نفسه
  const blocks: FeedBlock[] = [{ type: 'message', id: 'goal', at: createdAt, from: 'user', to: 'lead', text: goal }];
  const known = new Set<string>(); // المهام اللي انذكرت من قبل: رجوعها للدور مو مهمة جديدة
  const isNew = (e: TeamLog | undefined) => e?.kind === 'task' && e.status === 'pending' && !known.has(e.task ?? '');
  const add = (entry: TeamLog, event: EventText) => {
    const item: FeedEvent = { tone: 'plain', who: '', target: '', detail: '', ...event, id: entry.id, at: entry.at };
    const last = blocks.at(-1);
    if (last?.type === 'events') last.list.push(item);
    else blocks.push({ type: 'events', id: entry.id, list: [item] });
  };

  for (let i = 0; i < log.length; i++) {
    const entry = log[i];
    if (entry.kind === 'message') {
      blocks.push({ type: 'message', id: entry.id, at: entry.at, from: entry.from ?? '', to: entry.to ?? '', text: entry.text ?? '' });
    } else if (isNew(entry)) {
      // القائد يوزّع كم مهمة سوا: سطر واحد، وتفاصيلها بلوحة المهام
      let end = i;
      while (isNew(log[end + 1])) end++;
      const given = log.slice(i, end + 1);
      for (const e of given) known.add(e.task ?? '');
      const owners = [...new Set(given.map(name))].join(tr('، ', ', '));
      add(entry, given.length > 1
        ? { who: LEAD_NAME, text: tr(`وزّع ${count(given.length, NOUNS.task)} على`, `assigned ${count(given.length, NOUNS.task)} to`), target: owners }
        : { who: LEAD_NAME, text: tr(`كلّف ${owners} بـ`, `gave ${owners} the task`), target: entry.title });
      i = end;
    } else add(entry, eventOf(entry));
  }
  return blocks;
}
