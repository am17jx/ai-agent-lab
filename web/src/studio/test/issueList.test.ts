import { expect, test } from 'vitest';
import { followTo, issuesOf, kindsOf } from '../issueList';
import { sourceText } from '../text';
import type { Issue } from '../types';

const issue = (id: number, over: Partial<Issue>): Issue => ({
  id, title: `م${id}`, kind: 'bug', severity: 'medium', details: '', suggestion: '', file: '', line: null, source: { type: 'user' },
  status: 'open', count: 1, firstAt: id, lastAt: id, resolvedAt: null, note: '', work: null, ...over,
});
const LIST = [
  issue(1, { severity: 'low' }),
  issue(2, { severity: 'critical', kind: 'security' }),
  issue(3, { status: 'fixing' }),
  issue(4, {}),
  issue(5, { status: 'resolved', resolvedAt: 50 }),
  issue(6, { status: 'resolved', resolvedAt: 90 }),
  issue(7, { status: 'ignored' }),
];
const ids = (list: Issue[]) => list.map((i) => i.id);

test('المفتوحة: الأخطر أول وبعدها الأحدث، واللي تنحل هسه تبقى وياهم', () => {
  expect(ids(issuesOf(LIST, 'open', null))).toEqual([2, 4, 3, 1]);
  expect(ids(issuesOf(LIST, 'open', 'security'))).toEqual([2]);
});

test('المحلولة: آخر وحدة انحلت أول، والمتروكة لوحدها', () => {
  expect(ids(issuesOf(LIST, 'resolved', null))).toEqual([6, 5]);
  expect(ids(issuesOf(LIST, 'ignored', null))).toEqual([7]);
});

test('عدد كل نوع بالحالة المعروضة بس', () => {
  expect(kindsOf(LIST, 'open')).toEqual([['bug', 3], ['security', 1]]);
  expect(kindsOf(LIST, 'resolved')).toEqual([['bug', 2]]);
});

test('اللي يتحقق من مشكلة ينتقل وياها لقائمتها، وغير هذا يبقى بمكانه', () => {
  const at = (status: Issue['status'], id = 1) => issue(id, { status });
  expect(followTo(at('resolved'), at('verifying'), 'resolved')).toBe('open');
  expect(followTo(at('verifying'), at('resolved'), 'open')).toBe('resolved');
  expect(followTo(at('verifying'), at('open'), 'open')).toBeNull(); // التحقق ما نجح: بعدها بالمفتوحة
  expect(followTo(at('verifying'), at('resolved'), 'ignored')).toBeNull(); // المستخدم راح لقائمة ثانية
  expect(followTo(at('open'), at('resolved'), 'open')).toBeNull(); // سدّها بيده
  expect(followTo(at('verifying'), at('resolved', 2), 'open')).toBeNull();
});

test('المصدر ينكتب باسم الفحص والقائد، مو بالكود', () => {
  const name = (id: string) => ({ security: 'الأمان' })[id] ?? id;
  expect(sourceText({ type: 'check', by: 'security' }, name)).toBe('فحص الأمان');
  expect(sourceText({ type: 'team', by: 'lead' }, name)).toBe('لاحظها القائد');
});
