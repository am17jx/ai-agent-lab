import { expect, test } from 'vitest';
import { formatRoute, parseRoute, type Route } from '../route';

test('كل صفحة عنوانها يرجع لنفسها', () => {
  const routes: Route[] = [
    { page: 'projects' },
    { page: 'project', pid: 'abc' },
    { page: 'project', pid: 'abc', chat: 'c1' },
    { page: 'project', pid: 'abc', team: 't1' },
    { page: 'project', pid: 'abc', team: 't1', member: 'm1' },
    { page: 'project', pid: 'abc', section: 'issues' },
    { page: 'project', pid: 'abc', section: 'notes' },
    { page: 'project', pid: 'abc', section: 'checks', item: 'c/1' },
  { page: 'project', pid: 'abc', section: 'reports', item: 'r1' },
  { page: 'project', pid: 'abc', section: 'reports', item: 'r1', session: true },
    { page: 'project', pid: 'abc', section: 'review', item: 'ab12' },
    { page: 'project', pid: 'abc', section: 'skills', item: 'plugin:power:plan' },
  ];
  for (const route of routes) expect(parseRoute(formatRoute(route))).toEqual(route);
});

test('عنوان فاضي أو غلط يرجع للمشاريع، وقسم ما نعرفه يرجع لصفحة المشروع', () => {
  for (const hash of ['', '#', '#/', '#/nope', '#/lab/home', '#/p', '#/%E0%A4%A']) expect(parseRoute(hash)).toEqual({ page: 'projects' });
  expect(parseRoute('#/p/abc/xyz')).toEqual({ page: 'project', pid: 'abc' });
  expect(parseRoute('#/p/abc/c')).toEqual({ page: 'project', pid: 'abc' });
});
