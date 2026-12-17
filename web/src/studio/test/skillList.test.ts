import { expect, test } from 'vitest';
import { withCommand } from '../completions';
import { findSkills, skillName } from '../skillList';

const skill = (name: string, description = '', plugin: string | null = null) => ({ name, description, plugin });

test('البحث بالاسم والوصف، واسم المهارة أول', () => {
  const list = [skill('notes', 'يكتب pdf'), skill('pdf', 'ملفات'), skill('plan', 'خطة', 'power')];
  expect(findSkills(list, '/PDF').map((s) => s.name)).toEqual(['pdf', 'notes']);
  expect(findSkills(list, 'power خطة').map(skillName)).toEqual(['power:plan']);
  expect(findSkills(list, ' ')).toEqual(list);
  expect(findSkills(list, 'xyz')).toEqual([]);
});

test('استدعاء المهارة يصير أول الرسالة، واللي مكتوب يبقى', () => {
  expect(withCommand('', 'pdf')).toBe('/pdf ');
  expect(withCommand('لخص الملف', 'pdf')).toBe('/pdf لخص الملف');
  expect(withCommand('/docx لخص الملف', 'anthropic-skills:pdf')).toBe('/anthropic-skills:pdf لخص الملف');
  expect(withCommand('/src/app.ts بيه خطأ', 'pdf')).toBe('/pdf /src/app.ts بيه خطأ');
});
