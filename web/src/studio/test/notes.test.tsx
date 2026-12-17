// الملاحظات على الفرق: مكانها، ومحررها، ومتى تصير نتيجة الاختبار قديمة
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { DiffView, pointKey } from '../Code';
import { isStale } from '../CopyTests';
import type { CopyTests, Hunk } from '../types';

const hunks: Hunk[] = [{ oldStart: 4, oldLines: 2, newStart: 4, newLines: 2, lines: [' same', '-old', '+new'] }];

test('بصفحة المراجعة كل سطر ينضغط، والمحذوف ما ينخلط وية الجديد بنفس الرقم', () => {
  const html = renderToStaticMarkup(<DiffView hunks={hunks} path="a.txt" onLine={() => {}} marked={new Set(['5'])} editor={{ at: '-5', node: <i>المحرر</i> }} />);
  expect(html.match(/<button/g)).toHaveLength(3);
  expect(html.match(/bg-cerulean\/40/g)).toHaveLength(1);
  // المحرر تحت السطر المحذوف، وقبل الجديد
  expect(html.indexOf('old')).toBeLessThan(html.indexOf('المحرر'));
  expect(html.indexOf('المحرر')).toBeLessThan(html.indexOf('new'));
  expect([pointKey({ line: 5, removed: true }), pointKey({ line: 5, removed: false })]).toEqual(['-5', '5']);
});

test('برا المراجعة الفرق للقراءة بس', () => {
  expect(renderToStaticMarkup(<DiffView hunks={hunks} path="a.txt" />)).not.toContain('<button');
});

test('نتيجة الاختبار تصير قديمة إذا تغيّر ملف بعدها', () => {
  const tests = (endedAt: number | null, touchedAt: number) => ({ commands: [], env: [], touchedAt, job: { endedAt } }) as unknown as CopyTests;
  expect([isStale(tests(10, 5)), isStale(tests(10, 11)), isStale(tests(null, 11))]).toEqual([false, true, false]);
});
