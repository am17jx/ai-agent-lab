import { expect, test } from 'vitest';
import { budgetLabel, parseThousands } from '../Budget';
import { urls } from '../client';
import { noticeText, teamReason } from '../text';

test('السقف المكتوب بالألف، والغلط ما ينقبل', () => {
  expect(parseThousands('300')).toBe(300_000);
  expect(parseThousands(' 12.5 ')).toBe(12_500);
  for (const bad of ['', ' ', '5', '-20', 'abc', '99999999']) expect(parseThousands(bad)).toBeNull();
});

test('ملخص السقف على الزر', () => {
  expect(budgetLabel(null)).toBe('');
  expect(budgetLabel({ tokens: 200_000, limit: null })).toBe('200K');
  expect(budgetLabel({ tokens: 200_000, limit: 80 })).toBe('200K · 80%');
});

test('التوقف بالسقف يكول شنو وصل وشنو يسوي المستخدم', () => {
  const budget = { by: 'tokens', cap: 200_000, used: 210_000 } as const;
  expect(noticeText({ id: '1', at: 0, type: 'notice', level: 'warn', text: '', code: 'budget', budget }).text).toBe('وصل سقف الصرف: 210K من 200K توكن. اكتب «كمّل» إذا تريده يستمر.');
  expect(teamReason({ code: 'budget', budget })).toContain('«كمّل»');
  expect(teamReason({ code: 'budget', budget: { by: 'limit', cap: 80, used: 81 } })).toContain('81%');
});

test('ملفات النسخة المعزولة إلها عنوان غير ملفات المشروع', () => {
  expect(urls.changes('p')).toBe('/projects/p/changes');
  expect(urls.changes('p', 'ab')).toBe('/projects/p/changes?copy=ab');
  expect(urls.diff('p', 'a b.ts', 'ab')).toBe('/projects/p/diff?path=a%20b.ts&copy=ab');
});
