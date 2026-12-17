import { expect, test } from 'vitest';
import { chatGlow, teamGlow } from '../parts';
import { entriesOf } from '../Sessions';
import type { ChatSummary, TeamSummary } from '../types';
import { usedPercent } from '../Usage';

const chat = (id: string, changes: Partial<ChatSummary> = {}): ChatSummary => ({ id, projectId: 'p', title: id, status: 'idle', waiting: 0, error: false, unread: false, ...changes });
const team = (id: string, changes: Partial<TeamSummary> = {}): TeamSummary => ({
  id, projectId: 'p', goal: id, status: 'done', reason: null, createdAt: 1, updatedAt: 1, members: 2, tasks: 1, done: 1, working: false, waiting: 0, ...changes,
});

test('المحادثات والفرق بقائمة وحدة، الأحدث فوق، والشغالة هسه (بدون وقت) أول شي', () => {
  const list = entriesOf('p', [chat('قديمة', { updatedAt: 10 }), chat('شغالة', { status: 'running' })], [team('فريق', { updatedAt: 20 })], 100);
  expect(list.map((e) => e.title)).toEqual(['شغالة', 'فريق', 'قديمة']);
  expect(list[1]).toMatchObject({ route: { page: 'project', pid: 'p', team: 'فريق' }, glow: 'done' });
  expect(list[2].route).toEqual({ page: 'project', pid: 'p', chat: 'قديمة' });
});

test('اللي يحتاج المستخدم يبين بخط أعرض', () => {
  const bold = (chats: ChatSummary[], teams: TeamSummary[] = []) => entriesOf('p', chats, teams, 1)[0].bold;
  expect([bold([chat('a')]), bold([chat('a', { unread: true })]), bold([chat('a', { status: 'waiting', waiting: 1 })])]).toEqual([false, true, true]);
  expect([bold([], [team('a')]), bold([], [team('a', { waiting: 2 })])]).toEqual([false, true]);
});

test('علامة المحادثة: القرار أهم شي، وبعده الشغل، وبعده الخطأ', () => {
  expect(chatGlow(chat('a', { status: 'waiting', error: true }))).toBe('waiting');
  expect(chatGlow(chat('a', { status: 'starting', unread: true }))).toBe('running');
  expect(chatGlow(chat('a', { error: true, unread: true }))).toBe('error');
  expect([chatGlow(chat('a', { unread: true })), chatGlow(chat('a'))]).toEqual(['done', 'idle']);
});

test('علامة الفريق: المتوقف ينتظرك، إلا إذا السبب خطأ', () => {
  expect(teamGlow(team('a', { status: 'running', waiting: 1 }))).toBe('waiting');
  expect(teamGlow(team('a', { status: 'running' }))).toBe('running');
  expect(teamGlow(team('a', { status: 'stopped', working: true }))).toBe('running');
  expect(teamGlow(team('a', { status: 'paused', reason: { code: 'turn_limit' } }))).toBe('waiting');
  expect(teamGlow(team('a', { status: 'paused', reason: { code: 'member_error' } }))).toBe('error');
  expect([teamGlow(team('a')), teamGlow(team('a', { status: 'stopped' }))]).toEqual(['done', 'idle']);
});

test('المصروف من الحد: ما يعبر 100، ويرجع صفر لما يتجدد الحد', () => {
  const used = (value: number, resetsAt: number | null) => usedPercent({ id: 'five_hour', used: value, resetsAt }, 1000);
  expect([used(0.706, 2000), used(1.2, 2000), used(0.9, 1000), used(0.5, null)]).toEqual([71, 100, 0, 50]);
});
