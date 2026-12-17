import { expect, test } from 'vitest';
import { follows } from '../follow';

test('يلحق آخر الكلام لحد ما المستخدم يصعد بنفسه', () => {
  expect(follows(true, 0, 10)).toBe(true);
  expect(follows(true, 300, -80)).toBe(false); // صعد
  expect(follows(false, 300, 40)).toBe(false); // نزل شوية وبعده مو بالأخير
  expect(follows(false, 20, 40)).toBe(true); // وصل للأخير
});

test('الكلام كبر أو المساحة صغرت قبل ما يوصل حدث التمرير: المستخدم ما صعد، فنبقى نلحق', () => {
  expect(follows(true, 340, 0)).toBe(true);
  expect(follows(true, 340, 120)).toBe(true);
  expect(follows(false, 340, 0)).toBe(false);
});
