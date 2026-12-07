import { describe, expect, test } from 'vitest';
import { codePoint, countHidden, diffLines, diffWords, sideBySide, splitHidden, withContext } from './diffLines';

const kinds = (oldText: string, newText: string) => diffLines(oldText, newText).map((l) => `${l.kind}:${l.text}`);

describe('diffLines', () => {
  test('نفس النص: كله same', () => {
    expect(kinds('a\nb', 'a\nb')).toEqual(['same:a', 'same:b']);
  });

  test('سطر تغيّر بالنص: الحذف قبل الإضافة، والباقي same', () => {
    expect(kinds('a\nb\nc', 'a\nB\nc')).toEqual(['same:a', 'del:b', 'add:B', 'same:c']);
  });

  test('إضافة وحذف بأماكن مختلفة', () => {
    expect(kinds('a\nb\nc\nd', 'a\nc\nd\ne')).toEqual(['same:a', 'del:b', 'same:c', 'same:d', 'add:e']);
  });

  test('نهايات سطور Windows (\\r\\n): بس السطر اللي تغيّر يطلع متغيّر', () => {
    expect(kinds('a\r\nb\r\nc\r\n', 'a\nB\nc\n')).toEqual(['same:a', 'del:b', 'add:B', 'same:c', 'same:']);
  });

  test('من فاضي، ولـ فاضي', () => {
    expect(kinds('', 'x')).toEqual(['del:', 'add:x']);
    expect(kinds('x', '')).toEqual(['del:x', 'add:']);
  });

  test('كل سطور القديم والجديد موجودة بالترتيب', () => {
    const oldText = 'let a = 1;\n// تعليق\nfunction f() {\n  return a;\n}\n';
    const newText = 'let a = 2;\n// تعليق\nfunction f(x) {\n  return a + x;\n}\n';
    const lines = diffLines(oldText, newText);
    expect(lines.filter((l) => l.kind !== 'add').map((l) => l.text).join('\n')).toBe(oldText);
    expect(lines.filter((l) => l.kind !== 'del').map((l) => l.text).join('\n')).toBe(newText);
  });
});

describe('withContext', () => {
  test('السطور البعيدة عن التغيير تنطوي بعددها، و3 سطور حوله تبين', () => {
    const oldText = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n');
    const newText = oldText.replace('l10', 'L10');
    const rows = withContext(diffLines(oldText, newText));
    expect(rows[0]).toEqual({ kind: 'skip', count: 7 });
    expect(rows.slice(1, 4).map((r) => ('text' in r ? r.text : ''))).toEqual(['l7', 'l8', 'l9']);
    expect(rows.slice(4, 6)).toEqual([{ kind: 'del', text: 'l10' }, { kind: 'add', text: 'L10' }]);
    expect(rows.at(-1)).toEqual({ kind: 'skip', count: 6 });
  });

  test('سطر واحد بين تغييرين ما ينطوي (السطر «⋯ 1» بنفس طوله)', () => {
    const oldText = Array.from({ length: 9 }, (_, i) => `l${i + 1}`).join('\n');
    const newText = oldText.replace('l1', 'L1').replace('l9', 'L9');
    const rows = withContext(diffLines(oldText, newText));
    expect(rows.some((r) => r.kind === 'skip')).toBe(false);
    expect(rows.filter((r) => r.kind === 'same').map((r) => ('text' in r ? r.text : ''))).toEqual(['l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8']);
    // سطرين ينطوون عادي
    const longer = Array.from({ length: 10 }, (_, i) => `l${i + 1}`).join('\n');
    expect(withContext(diffLines(longer, longer.replace('l1\n', 'L1\n').replace('l10', 'L10')))).toContainEqual({ kind: 'skip', count: 2 });
  });
});

// الأجزاء اللي تغيّرت بس، بكل جهة
const changedParts = (oldLine: string, newLine: string) =>
  diffWords(oldLine, newLine).map((parts) => parts.filter((p) => p.changed).map((p) => p.text));

describe('diffWords', () => {
  test('بالكود: الرقم اللي تغيّر بس يتظلل، والباقي نفسه', () => {
    const [before, after] = diffWords('let a = 1;', 'let a = 2;');
    expect(before).toEqual([{ text: 'let a = ', changed: false }, { text: '1', changed: true }, { text: ';', changed: false }]);
    expect(after.map((p) => p.text).join('')).toBe('let a = 2;');
    expect(changedParts('let a = 1;', 'let a = 2;')).toEqual([['1'], ['2']]);
  });

  test('بالعربي: الكلمة كاملة، مو حرف حرف', () => {
    expect(changedParts('الجواب صحيح هنا', 'الجواب غلط هنا')).toEqual([['صحيح'], ['غلط']]);
  });

  test('كلمة انضافت بس: ما شي متظلل بـ «قبل»', () => {
    expect(changedParts('return a;', 'return a + x;')).toEqual([[], [' + x']]);
  });
});

describe('sideBySide', () => {
  test('أرقام السطور لكل جهة، والزايد يقابله فراغ، وسطرين ما يتشابهون بدون تظليل', () => {
    const rows = sideBySide(diffLines('a\nb\nc', 'a\nB\nc\nd'));
    expect(rows).toEqual([
      { kind: 'same', before: { no: 1, text: 'a' }, after: { no: 1, text: 'a' } },
      { kind: 'change', before: { no: 2, text: 'b' }, after: { no: 2, text: 'B' } },
      { kind: 'same', before: { no: 3, text: 'c' }, after: { no: 3, text: 'c' } },
      { kind: 'change', before: null, after: { no: 4, text: 'd' } },
    ]);
  });

  test('السطر اللي تغيّر يقابل نسخته الشبيهة، حتى لو انضاف سطر قبلها', () => {
    const oldText = 'f() {\n  return s.split(/x/);\n}';
    const newText = 'f() {\n  if (!s) return 0;\n  return s.split(/x/u);\n}';
    const rows = sideBySide(diffLines(oldText, newText)).filter((r) => r.kind === 'change');
    expect(rows.map((r) => [r.before?.text ?? null, r.after?.text ?? null])).toEqual([
      [null, '  if (!s) return 0;'],
      ['  return s.split(/x/);', '  return s.split(/x/u);'],
    ]);
    expect(rows[1].after?.parts?.filter((p) => p.changed).map((p) => p.text)).toEqual(['u']);
    expect(rows[1].before?.parts?.some((p) => p.changed)).toBe(false);
  });

  test('سطور «قبل» و«بعد» كلها موجودة بالترتيب', () => {
    const oldText = 'x\ny\nz\nw';
    const newText = 'x\nY1\nY2\nw\nv';
    const rows = sideBySide(diffLines(oldText, newText));
    expect(rows.flatMap((r) => (r.before ? [r.before.text] : [])).join('\n')).toBe(oldText);
    expect(rows.flatMap((r) => (r.after ? [r.after.text] : [])).join('\n')).toBe(newText);
  });
});

describe('splitHidden', () => {
  const RLO = String.fromCharCode(0x202e);
  const ZWSP = String.fromCharCode(0x200b);
  const BOM = String.fromCharCode(0xfeff);

  test('الحرف اللي يقلب ترتيب السطر، والمسافة بعرض صفر: كل وحد جزء مخفي لوحده', () => {
    expect(splitHidden(`ok = 1; /*${RLO} } */${ZWSP}x`)).toEqual([
      { text: 'ok = 1; /*', hidden: false },
      { text: RLO, hidden: true },
      { text: ' } */', hidden: false },
      { text: ZWSP, hidden: true },
      { text: 'x', hidden: false },
    ]);
    expect(codePoint(RLO)).toBe('U+202E');
  });

  test('التاب والعربي عادي، و BOM مخفي', () => {
    expect(splitHidden('\tمرحبا')).toEqual([{ text: '\tمرحبا', hidden: false }]);
    expect(splitHidden(`${BOM}# a`)).toEqual([{ text: BOM, hidden: true }, { text: '# a', hidden: false }]);
  });

  test('countHidden: نهايات السطور (\\n و \\r) ما تنحسب', () => {
    expect(countHidden(`a\r\nb\n${RLO}c${ZWSP}`)).toBe(2);
  });
});
