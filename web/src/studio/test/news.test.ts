import { expect, test } from 'vitest';
import { newsBetween } from '../notify';
import type { AppState, ChatSummary, TeamSummary } from '../types';

const chat = (changes: Partial<ChatSummary> = {}): ChatSummary => ({ id: 'c', projectId: 'p', title: 'سلة المشتريات', status: 'running', waiting: 0, error: false, unread: false, ...changes });
const team = (changes: Partial<TeamSummary> = {}): TeamSummary => ({
  id: 't', projectId: 'p', goal: 'نسوي موقع', status: 'running', reason: null, createdAt: 1, updatedAt: 1, members: 3, tasks: 4, done: 1, working: true, waiting: 0, ...changes,
});
const app = (chats: ChatSummary[] = [], teams: TeamSummary[] = []): AppState => ({ chats, teams, limits: null });
const titles = (before: AppState, after: AppState) => newsBetween(before, after).map((n) => n.title);

test('قرار جديد يستاهل إشعار، والقرار اللي ينتظر من قبل لا', () => {
  const waiting = app([chat({ status: 'waiting', waiting: 1 })]);
  expect(titles(app([chat()]), waiting)).toEqual(['ينتظر قرارك']);
  expect(titles(waiting, app([chat({ status: 'waiting', waiting: 1, title: 'عنوان جديد' })]))).toEqual([]);
  expect(titles(waiting, app([chat({ status: 'waiting', waiting: 2 })]))).toEqual(['ينتظر قرارك']);
});

test('محادثة خلصت أو وقفت بخطأ، والإشعار يودّي إلها', () => {
  expect(newsBetween(app([chat()]), app([chat({ status: 'idle', unread: true })]))).toEqual([
    { id: 'c', title: 'خلص', body: 'سلة المشتريات', route: { page: 'project', pid: 'p', chat: 'c' } },
  ]);
  expect(titles(app([chat()]), app([chat({ status: 'idle', error: true })]))).toEqual(['وقف بخطأ']);
  expect(titles(app([chat({ status: 'idle' })]), app([chat({ status: 'idle' })]))).toEqual([]);
});

test('جلسة اختفت بدون خبر (السيرفر انطفى أو انحذفت): ما نكول عنها خلصت', () => {
  expect(titles(app([chat()], [team()]), app())).toEqual([]);
});

test('الفريق: قرار، أو خلص، أو متوقف ينتظر، أو عضو وقف بخطأ', () => {
  const end = (changes: Partial<TeamSummary>) => titles(app([], [team()]), app([], [team({ working: false, ...changes })]));
  expect(end({ status: 'running', waiting: 1 })).toEqual(['الفريق ينتظر قرارك']);
  expect(end({ status: 'done' })).toEqual(['الفريق خلص']);
  expect(end({ status: 'paused', reason: { code: 'stalled' } })).toEqual(['الفريق متوقف وينتظرك']);
  expect(end({ status: 'paused', reason: { code: 'member_error', member: 'web' } })).toEqual(['الفريق وقف بخطأ']);
});

test('فريق أوقفه المستخدم بنفسه ما يحتاج إشعار', () => {
  expect(titles(app([], [team()]), app([], [team({ status: 'stopped', working: false })]))).toEqual([]);
});
