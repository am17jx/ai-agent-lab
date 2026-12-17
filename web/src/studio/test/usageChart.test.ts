import { expect, test } from 'vitest';
import { dateOf, dayShort, labelled, niceMax } from '../usageChart';

test('المقياس رقم مدوّر يكفي أعلى يوم', () => {
  expect([0, 1, 37_000, 100_000, 1_200_000, 8_100_000].map(niceMax)).toEqual([1000, 1, 40_000, 100_000, 2_000_000, 10_000_000]);
});

test('اليوم بتوقيت الجهاز، فما ينقص واحد غرب كرينتش', () => {
  const d = dateOf('2026-12-01');
  expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 1, 0]);
});

test('التاريخ تحت العمود قصير: يوم/شهر', () => {
  expect(dayShort('2026-12-06')).toBe('6/12');
});

test('آخر يوم ينكتب اسمه دائمًا، والأسماء ما تزدحم', () => {
  expect([...labelled(7)].sort((a, b) => a - b)).toEqual([0, 2, 4, 6]);
  for (const n of [7, 30, 90]) {
    expect(labelled(n).has(n - 1)).toBe(true);
    expect(labelled(n).size).toBeLessThanOrEqual(6);
  }
});
