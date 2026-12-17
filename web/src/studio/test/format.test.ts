import { expect, test } from 'vitest';
import { NOUNS, ago, bytes, count, dayGroup, duration, resetTime, tokens } from '../format';

const at = (text: string) => new Date(text).getTime();
const now = at('2026-12-16T15:00:00');

test('قبل كم: بالدقايق والساعات والأيام حسب التقويم', () => {
  expect(ago(now - 10_000, now)).toBe('هسه');
  expect(ago(now - 5 * 60_000, now)).toBe('قبل 5 د');
  expect(ago(at('2026-12-16T09:00:00'), now)).toBe('قبل 6 س');
  expect(ago(at('2026-12-15T23:59:00'), now)).toBe('أمس');
  expect(ago(at('2026-12-12T10:00:00'), now)).toBe('قبل 4 أيام');
  expect(ago(at('2026-11-02T10:00:00'), now)).toMatch(/2/);
  expect(ago(at('2026-11-02T10:00:00'), now)).not.toMatch(/2026/);
  expect(ago(at('2025-11-02T10:00:00'), now)).toMatch(/2025/);
});

test('البارحة بالليل هو أمس حتى لو قبل ساعتين', () => {
  const early = at('2026-12-16T01:00:00');
  expect(ago(at('2026-12-15T23:00:00'), early)).toBe('أمس');
  expect(dayGroup(at('2026-12-15T23:00:00'), early)).toBe('أمس');
});

test('أقسام القائمة', () => {
  expect(dayGroup(now, now)).toBe('اليوم');
  expect(dayGroup(at('2026-12-11T10:00:00'), now)).toBe('آخر 7 أيام');
  expect(dayGroup(at('2026-11-25T10:00:00'), now)).toBe('آخر 30 يوم');
  expect(dayGroup(at('2026-01-01T10:00:00'), now)).toBe('أقدم');
});

test('رجوع الحد: الساعة إذا اليوم، وإلا اليوم وياها', () => {
  expect(resetTime(at('2026-12-16T20:00:00'), now)).toMatch(/^8:00/);
  expect(resetTime(at('2026-12-17T08:00:00'), now)).toMatch(/^باجر 8:00/);
  expect(resetTime(at('2026-12-20T08:00:00'), now)).toMatch(/^الأحد 8:00/);
});

test('المدد', () => {
  expect(duration(340)).toBe('340 ملّي ثانية');
  expect(duration(3240)).toBe('3.2 ث');
  expect(duration(7000)).toBe('7 ث');
  expect(duration(42_000)).toBe('42 ث');
  expect(duration(134_000)).toBe('2 د 14 ث');
  expect(duration(120_000)).toBe('2 د');
  expect(duration(3_900_000)).toBe('1 س 5 د');
});

test('التوكنات والأحجام', () => {
  expect([950, 1000, 8400, 33_210, 1_000_000, 1_250_000].map(tokens)).toEqual(['950', '1K', '8.4K', '33K', '1M', '1.3M']);
  expect([500, 2048, 20_480, 3_500_000].map(bytes)).toEqual(['500 B', '2.0 KB', '20 KB', '3.3 MB']);
});

test('العدد والمعدود بالعربي', () => {
  expect([1, 2, 3, 10, 11, 100].map((n) => count(n, NOUNS.file))).toEqual(['ملف واحد', 'ملفين', '3 ملفات', '10 ملفات', '11 ملف', '100 ملف']);
  expect(count(1, NOUNS.task)).toBe('مهمة وحدة');
});
