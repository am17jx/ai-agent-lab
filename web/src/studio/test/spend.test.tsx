import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { SpendDetails } from '../Spend';
import { money, risePercent, spent, teamSpend } from '../spending';
import type { Member, TeamState } from '../types';

const member = (name: string, usage: Member['usage'], cost = 0): Member => ({ id: name, name, role: '', lead: name === 'lead', current: null, error: null, context: null, cost, usage, status: 'working' });
const members = [member('lead', { input: 10, output: 90, cacheWrite: 900, cacheRead: 50_000 }, 0.5), member('a', { input: 0, output: 4000, cacheWrite: 1000, cacheRead: 0 }), member('b', null)];

test('المجموع: الجديد والمكتوب، والذاكرة المؤقتة لوحدها', () => {
  expect(spent(null)).toBe(0);
  expect(teamSpend(members)).toMatchObject({ total: 6000, read: 1910, written: 4090, cached: 50_000, cost: 0.5 });
  expect(teamSpend(members).members.map((m) => [m.name, m.tokens])).toEqual([['a', 5000], ['lead', 1000], ['b', 0]]);
  expect([risePercent(0), risePercent(0.004), risePercent(0.21)]).toEqual(['0%', 'أقل من 1%', '21%']);
  expect([money(0.001), money(1.5)]).toEqual(['أقل من $0.01', '$1.50']);
});

test('التفاصيل: الحد وشكد زاد، وفريق قديم بدون أرقام ما يوقع', () => {
  const state = { id: 't', projectId: 'p', members, limits: [{ id: 'five_hour', used: 0.23, resetsAt: null, rise: 0.21 }] } as unknown as TeamState;
  const limits = { status: 'allowed', resetsAt: null, at: 0, windows: [{ id: 'five_hour', used: 0.23, resetsAt: null }] };
  const html = renderToStaticMarkup(<SpendDetails state={state} limits={limits} now={1} />);
  for (const part of ['23%', '21%', '5K', '50K', '$0.50', 'ما تدفع']) expect(html).toContain(part);
  const old = { id: 't', projectId: 'p', members: [member('lead', undefined as never)] } as unknown as TeamState;
  expect(renderToStaticMarkup(<SpendDetails state={old} limits={null} now={1} />)).not.toContain('زاد');
});
