// العمليات الجاية من قناة التحديث ← الحالة الجديدة. دوال صافية: ما تعدّل على القديم، فالمكونات تعرف شنو تغيّر
import type { AppOp, AppState, ChatOp, ChatState, ChatSummary, Item, RunOp, RunState, TeamOp, TeamState, TeamSummary } from './types';

export function applyChat(state: ChatState, ops: ChatOp[]): ChatState {
  let items = state.items;
  let owned = false;
  const own = () => {
    if (!owned) items = [...items];
    owned = true;
    return items;
  };
  // التغيير دائمًا تقريبًا بآخر المحادثة، فنفتش من النهاية
  const find = (id: string) => items.findLastIndex((i) => i.id === id);
  let changes: Partial<ChatState> = {};
  for (const op of ops) {
    switch (op.op) {
      case 'put': {
        const at = find(op.item.id);
        if (at === -1) own().push(op.item);
        else own()[at] = op.item;
        break;
      }
      case 'append': {
        const at = find(op.id);
        const item = items[at];
        if (item && 'text' in item) own()[at] = { ...item, text: item.text + op.text } as Item;
        break;
      }
      case 'remove':
        items = items.filter((i) => i.id !== op.id);
        owned = true;
        break;
      case 'reset':
        items = [];
        owned = true;
        break;
      case 'state':
        changes = { ...changes, ...op.state };
        break;
    }
  }
  return { ...state, ...changes, items };
}

export const applyTeam = (state: TeamState, ops: TeamOp[]): TeamState => ops.reduce((s, op) => ({ ...s, ...op.state }), state);

const MAX_LINES = 3000; // مثل السيرفر
export const applyRun = (state: RunState, ops: RunOp[]): RunState => ops.reduce((s, op) => {
  if (op.op === 'state') return { ...s, ...op.state };
  const last = s.lines.at(-1)?.n ?? 0;
  const fresh = op.lines.filter((l) => l.n > last); // ممكن انرسلت وية اللقطة هم
  return fresh.length ? { ...s, lines: [...s.lines, ...fresh].slice(-MAX_LINES) } : s;
}, state);

// تستاهل تنعرض بقائمة «الشغال هسه»: شغالة، أو تنتظر، أو خلصت وما انشافت
export const chatActive = (c: ChatSummary) => c.status !== 'idle' || (!c.check && (c.unread || c.error));
export const teamActive = (t: TeamSummary) => t.status === 'running' || t.working || t.waiting > 0;

const replace = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

// اللي تخلص تبقى بآخر حالة إلها، حتى الإشعارات تعرف شلون خلصت
export function applyApp(state: AppState, ops: AppOp[]): AppState {
  let next = state;
  for (const op of ops) {
    if (op.op === 'chat') next = { ...next, chats: replace(next.chats, op.chat) };
    else if (op.op === 'team') next = { ...next, teams: replace(next.teams, op.team) };
    else if (op.op === 'team_removed') next = { ...next, teams: next.teams.filter((t) => t.id !== op.teamId) };
    else if (op.op === 'limits') next = { ...next, [op.engine === 'codex' ? 'codexLimits' : 'limits']: op.limits };
  }
  return next;
}
