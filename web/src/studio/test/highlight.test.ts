import { expect, test } from 'vitest';
import { escapeHtml, highlightHunk, highlightLines, splitLines } from '../highlight';

const plain = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

test('عدد الأسطر والنص ما يتغيرون، وكل سطر HTML كامل لوحده', () => {
  const code = '/* تعليق\n على سطرين */\nconst a = `x\n${b}`; // <b>&\n';
  const lines = highlightLines(code, 'javascript');
  expect(lines.map(plain)).toEqual(code.split('\n'));
  for (const line of lines) expect((line.match(/<span/g) ?? []).length).toBe((line.match(/<\/span>/g) ?? []).length);
  expect(lines[1]).toContain('hljs-comment');
});

test('لغة غير معروفة أو بدون لغة: نص مهرّب بدون ألوان', () => {
  expect(highlightLines('<img onerror=x>', undefined)).toEqual(['&lt;img onerror=x&gt;']);
  expect(highlightLines('a<b', 'nope')).toEqual(['a&lt;b']);
  expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#x27;');
});

test('HTML داخل الكود يبقى نص مهما كانت اللغة', () => {
  for (const lang of ['xml', 'javascript', 'markdown', 'css', 'json', 'bash']) {
    const html = highlightLines('<script>alert(1)</script><img src=x onerror=alert(1)>', lang).join('');
    expect(html).not.toMatch(/<(?!\/?span\b)/);
  }
});

test('splitLines: span متداخل على أكثر من سطر', () => {
  expect(splitLines('<span class="a">1<span class="b">2\n3</span>4</span>\n5')).toEqual([
    '<span class="a">1<span class="b">2</span></span>',
    '<span class="a"><span class="b">3</span>4</span>',
    '5',
  ]);
});

test('الفرق: كل سطر ياخذ لونه من نسخته، والترتيب نفسه', () => {
  const lines = [' function a() {', '-  return "قديم";', '+  return 1;', '+  // جديد', ' }'];
  const html = highlightHunk(lines, 'javascript');
  expect(html.map(plain)).toEqual(lines.map((l) => l.slice(1)));
  expect(html[1]).toContain('hljs-string');
  expect(html[2]).toContain('hljs-number');
});

test('الفرق: إضافات بس أو حذف بس', () => {
  expect(highlightHunk(['+a', '+b'], undefined)).toEqual(['a', 'b']);
  expect(highlightHunk(['-a', '-b'], undefined)).toEqual(['a', 'b']);
});
