import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { applyApp } from '../reduce';
import { SpendDetails } from '../Spend';
import { staffModel, staffName, staffNote, withModel, withoutCodex } from '../StaffPicker';
import { engineOf, modelName, noticeText, usableModel } from '../text';
import type { AppState, Info, Limits, Member, NoticeItem, TeamState } from '../types';

const limits = (id: string, used: number): Limits => ({ status: 'allowed', resetsAt: null, at: 0, windows: [{ id, used, resetsAt: null }] });

test('الموديل يحدد المحرك، وموديل Codex مو موجود بالقائمة ينعرض اسمه بس', () => {
  expect([undefined, 'default', 'opus', 'codex:gpt-x'].map(engineOf)).toEqual(['claude', 'claude', 'claude', 'codex']);
  expect(modelName('codex:gpt-x', [])).toBe('gpt-x');
});

test('حدود كل محرك لوحدها', () => {
  let s: AppState = { chats: [], teams: [], limits: null };
  s = applyApp(s, [{ op: 'limits', limits: limits('five_hour', 0.1) }, { op: 'limits', engine: 'codex', limits: limits('day', 0.5) }]);
  expect([s.limits?.windows[0].used, s.codexLimits?.windows[0].used]).toEqual([0.1, 0.5]);
});

test('صرف الفريق: حدود Codex تبين بس إذا بيه موظف Codex', () => {
  const member = (name: string, model: string): Member => ({ id: name, name, model, role: '', lead: name === 'lead', current: null, error: null, context: null, cost: 0, usage: null, status: 'idle' });
  const html = (members: Member[]) => renderToStaticMarkup(<SpendDetails state={{ id: 't', projectId: 'p', members, limits: [{ id: 'codex_day', used: 0.5, resetsAt: null, rise: 0.31 }] } as unknown as TeamState} limits={limits('five_hour', 0.23)} codexLimits={limits('day', 0.5)} now={1} />);
  const mixed = html([member('lead', 'default'), member('a', 'codex:gpt-x')]);
  for (const part of ['23%', 'Codex: ', '50%', '31%']) expect(mixed).toContain(part);
  expect(html([member('lead', 'default')])).not.toContain('Codex');
});

test('موظف بموديل يخصه: النوع الجاهز والمكتوب', () => {
  const roles = [{ id: 'qa', name: 'الاختبارات', note: 'يفحص' }];
  const own = { name: 'سارة', role: 'ترجمة' };
  const [a, b] = [withModel('qa', 'codex:x'), withModel(own, 'opus')];
  expect([a, b]).toEqual([{ id: 'qa', model: 'codex:x' }, { ...own, model: 'opus' }]);
  expect([staffName('qa', roles), staffName(a, roles), staffNote(a, roles), staffName(b, roles), staffNote(b, roles)]).toEqual(['الاختبارات', 'الاختبارات', 'يفحص', 'سارة', 'ترجمة']);
  expect([staffModel('qa'), staffModel(a)]).toEqual([undefined, 'codex:x']);
});

test('سقف على حد Codex ينذكر باسمه', () => {
  const item = { id: 'n', type: 'notice', level: 'warn', code: 'budget', text: '', at: 1, budget: { by: 'limit', cap: 50, used: 60, engine: 'codex' } } as unknown as NoticeItem;
  expect(noticeText(item).text).toContain('حد Codex: 60%');
});

test('الربط انطفى: الاختيارات المحفوظة ترجع لـ Claude', () => {
  const info = (state: string) => ({ codex: { state } }) as unknown as Info;
  expect([usableModel('codex:x', info('off')), usableModel('opus', info('off')), usableModel('codex:x', info('ready')), usableModel('codex:x', undefined)]).toEqual(['default', 'opus', 'codex:x', 'codex:x']);
  const codex = { name: 'Codex', role: 'r', model: 'codex:x' };
  expect(withoutCodex(['qa', { id: 'security', model: 'codex:x' }, { id: 'docs', model: 'opus' }, codex, { ...codex, name: 'سارة' }])).toEqual(['qa', { id: 'security' }, { id: 'docs', model: 'opus' }, { name: 'سارة', role: 'r' }]);
});
