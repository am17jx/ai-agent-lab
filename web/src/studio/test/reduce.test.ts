import { expect, test } from 'vitest';
import { applyApp, applyChat, applyTeam, chatActive, teamActive } from '../reduce';
import type { AppState, ChatState, ChatSummary, Item, TeamState, TeamSummary } from '../types';

const text = (id: string, value: string): Item => ({ id, type: 'text', text: value, at: 1 });
const chat = (items: Item[]) => ({ id: 'c', title: '', status: 'idle', items }) as unknown as ChatState;

test('put يضيف بالنهاية أو يبدّل بنفس المكان', () => {
  const s = applyChat(chat([text('a', '1'), text('b', '2')]), [{ op: 'put', item: text('a', 'x') }, { op: 'put', item: text('c', '3') }]);
  expect(s.items.map((i) => 'text' in i && i.text)).toEqual(['x', '2', '3']);
});

test('append يكمل النص، وإذا العنصر مو موجود ما يصير شي', () => {
  const s = applyChat(chat([text('a', 'مر')]), [{ op: 'append', id: 'a', field: 'text', text: 'حبا' }, { op: 'append', id: 'zz', field: 'text', text: '؟' }]);
  expect(s.items).toEqual([text('a', 'مرحبا')]);
});

test('remove وبعدها put لنفس الرقم: العنصر ينتقل للنهاية (رسالة انقرت)', () => {
  const s = applyChat(chat([text('a', '1'), text('b', '2')]), [{ op: 'remove', id: 'a' }, { op: 'put', item: text('a', '1') }]);
  expect(s.items.map((i) => i.id)).toEqual(['b', 'a']);
});

test('الحالة تندمج، وreset يفرّغ العناصر بس', () => {
  const s = applyChat(chat([text('a', '1')]), [{ op: 'state', state: { title: 'عنوان' } }, { op: 'reset' }, { op: 'state', state: { status: 'running' } }]);
  expect(s).toMatchObject({ title: 'عنوان', status: 'running', items: [] });
});

test('ما يعدّل على الحالة القديمة، والعناصر اللي ما تغيّرت تبقى نفسها', () => {
  const before = chat([text('a', '1'), text('b', '2')]);
  const after = applyChat(before, [{ op: 'append', id: 'b', field: 'text', text: '!' }]);
  expect(before.items[1]).toEqual(text('b', '2'));
  expect(after.items[0]).toBe(before.items[0]);
  expect(applyChat(before, [{ op: 'state', state: { title: 'x' } }]).items).toBe(before.items);
});

test('الفريق: الحقول اللي وصلت بس تتبدل', () => {
  const s = applyTeam({ id: 't', goal: 'هدف', turns: 1 } as TeamState, [{ op: 'state', state: { turns: 2 } }, { op: 'state', state: { status: 'done' } }]);
  expect(s).toEqual({ id: 't', goal: 'هدف', turns: 2, status: 'done' });
});

test('القائمة العامة: آخر حالة لكل محادثة تبقى، حتى نعرف شلون خلصت', () => {
  const summary = (changes: Partial<ChatSummary>): ChatSummary => ({ id: 'c', projectId: 'p', title: '', status: 'running', waiting: 0, error: false, unread: false, ...changes });
  let s: AppState = { chats: [], teams: [], limits: null };
  s = applyApp(s, [{ op: 'chat', chat: summary({}) }]);
  expect(s.chats).toHaveLength(1);
  s = applyApp(s, [{ op: 'chat', chat: summary({ status: 'idle', unread: true }) }]);
  expect(s.chats[0].unread).toBe(true);
  s = applyApp(s, [{ op: 'chat', chat: summary({ status: 'idle' }) }]);
  expect(s.chats).toEqual([summary({ status: 'idle' })]);
  const same = applyApp(s, [{ op: 'files', projectId: 'p' }, { op: 'projects' }]);
  expect(same).toBe(s);
});

test('الشغال هسه: شغال، أو ينتظر، أو خلص وما انشاف', () => {
  const chat = (changes: Partial<ChatSummary>) => chatActive({ id: 'c', projectId: 'p', title: '', status: 'idle', waiting: 0, error: false, unread: false, ...changes });
  expect([chat({}), chat({ status: 'running' }), chat({ unread: true }), chat({ error: true })]).toEqual([false, true, true, true]);
  const team = (changes: Partial<TeamSummary>) => teamActive({ status: 'done', working: false, waiting: 0, ...changes } as TeamSummary);
  expect([team({}), team({ status: 'running' }), team({ status: 'stopped', working: true }), team({ waiting: 1 })]).toEqual([false, true, true, true]);
});

test('القائمة العامة: فريق انحذف ينشال', () => {
  const team = { id: 't', projectId: 'p', status: 'running', working: true, waiting: 0 } as TeamSummary;
  const s = applyApp({ chats: [], teams: [], limits: null }, [{ op: 'team', team }]);
  expect(s.teams).toHaveLength(1);
  expect(applyApp(s, [{ op: 'team_removed', projectId: 'p', teamId: 't' }]).teams).toEqual([]);
});
