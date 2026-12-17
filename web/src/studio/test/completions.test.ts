import { describe, expect, test } from 'vitest';
import { complete, findCommands, tokenAt } from '../completions';
import { mention } from '../drafts';

const command = (name: string, description = '') => ({ name, description, hint: '' });

describe('الكلمة عند المؤشر', () => {
  test('«/» أمر بس بأول الرسالة', () => {
    expect(tokenAt('/comp', 5)).toEqual({ kind: 'command', query: 'comp', start: 0, end: 5 });
    expect(tokenAt('/', 1)).toMatchObject({ kind: 'command', query: '' });
    expect(tokenAt('شوف /comp', 9)).toBeNull();
    expect(tokenAt('/compact شرح', 12)).toBeNull();
  });

  test('«@» ملف بأي مكان، بس مو بنص كلمة (مثل الإيميل)', () => {
    expect(tokenAt('راجع @src/ap', 12)).toEqual({ kind: 'file', query: 'src/ap', start: 5, end: 12 });
    expect(tokenAt('(@a', 3)).toMatchObject({ kind: 'file', query: 'a', start: 1 });
    expect(tokenAt('سطر\n@', 5)).toMatchObject({ kind: 'file', query: '' });
    expect(tokenAt('me@site.com', 11)).toBeNull();
    expect(tokenAt('@src/app.ts ', 12)).toBeNull();
  });

  test('المؤشر بنص الكلمة: كلها تنبدل، والكلام بعدها يبقى', () => {
    const text = 'راجع @src/app وصلحه';
    const token = tokenAt(text, 9)!;
    expect(token).toMatchObject({ query: 'src', end: 13 });
    expect(complete(text, token, mention('src/main.ts'))).toEqual({ text: 'راجع @src/main.ts وصلحه', caret: 18 });
  });
});

test('اسم ملف بيه مسافة ينحط بين علامتين', () => {
  expect(mention('docs/my file.md')).toBe('@"docs/my file.md" ');
  expect(complete('@my', tokenAt('@my', 3)!, mention('my file.md')).text).toBe('@"my file.md" ');
});

test('الأوامر: الأقرب أول، وجزء من اسم الإضافة يكفي', () => {
  const list = [command('superpowers:writing-plans'), command('recompact'), command('context', 'plan usage'), command('compact'), command('plan-x')];
  expect(findCommands(list, 'comp').map((c) => c.name)).toEqual(['compact', 'recompact']);
  expect(findCommands(list, 'plan').map((c) => c.name)).toEqual(['plan-x', 'superpowers:writing-plans', 'context']);
  expect(findCommands(list, 'zzz')).toEqual([]);
  expect(findCommands(list, '', 2)).toHaveLength(2);
});
