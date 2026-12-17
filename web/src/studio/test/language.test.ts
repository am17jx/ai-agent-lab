// @vitest-environment node
// كل نص عربي بالواجهة وبرسائل السيرفر لازم تكون وياه ترجمته: tr('عربي', 'English'). وكلام الترمينال بالإنكليزي بس
import { parseSync } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ARABIC = /[؀-ۿ]/;
const WEB = import.meta.glob<string>(['../../*.{ts,tsx}', '../*.{ts,tsx}', '!../format.ts'], { query: '?raw', import: 'default', eager: true }); // format.ts: الأعداد وياها ترجمتها بشكل ثاني
const SERVER = import.meta.glob<string>('../../../../lib/studio/*.js', { query: '?raw', import: 'default', eager: true });
const TERMINAL = import.meta.glob<string>(['../../../../start.js', '../../../../server.js', '../../../../lib/*.js'], { query: '?raw', import: 'default', eager: true });
const SAME = new Set(['عa', 'ع', 'العربية']); // نفسها باللغتين: قياس الخط، وزر تغيير اللغة

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

function textsWithout([file, code]: [string, string]): string[] {
  const found: string[] = [];
  const report = (node: Node) => found.push(`${file}:${code.slice(0, node.start).split('\n').length} ${code.slice(node.start, node.end).slice(0, 60)}`);
  const textOf = (node: Node): string => (node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value : node.type === 'TemplateElement' ? node.value.raw : '');
  const visit = (node: Node, translated: boolean) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return void node.forEach((n) => visit(n, translated));
    if (!translated && ARABIC.test(textOf(node)) && !SAME.has(textOf(node))) report(node);
    if (node.type === 'CallExpression') {
      if (node.callee.name === 'tr') {
        visit(node.arguments[0], true);
        return visit(node.arguments[1], false);
      }
    }
    for (const value of Object.values(node)) if (typeof value === 'object') visit(value, translated);
  };
  visit(parseSync(file, code).program, false);
  return found;
}

describe('لغة البرنامج', () => {
  it('ما في نص عربي بالواجهة بدون ترجمة', () => {
    expect(Object.keys(WEB).length).toBeGreaterThan(50);
    expect(Object.entries(WEB).flatMap(textsWithout)).toEqual([]);
  });

  it('ولا برسائل السيرفر', () => {
    expect(Object.keys(SERVER).length).toBeGreaterThan(30);
    expect(Object.entries(SERVER).flatMap(textsWithout)).toEqual([]);
  });

  it('ولا بنافذة الترمينال', () => {
    expect(Object.keys(TERMINAL).length).toBe(4);
    expect(Object.entries(TERMINAL).flatMap(textsWithout)).toEqual([]);
  });

  describe('بالإنكليزي', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.resetModules();
    });
    const english = () => {
      vi.resetModules();
      vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'agent-lab:language' ? '"en"' : null) });
    };

    it('العدد والوقت واتجاه النص الفاضي', async () => {
      english();
      const { NOUNS, ago, count, dayGroup, duration } = await import('../format');
      const now = new Date(2026, 11, 17, 12).getTime();
      expect([count(1, NOUNS.issue), count(2, NOUNS.issue), count(0, NOUNS.search)]).toEqual(['1 issue', '2 issues', '0 searches']);
      expect([ago(now, now), ago(now - 5 * 60_000, now), ago(now - 86_400_000, now)]).toEqual(['now', '5m ago', 'yesterday']);
      expect([duration(65_000), duration(2500), dayGroup(now, now)]).toEqual(['1m 5s', '2.5s', 'Today']);
      const { dirOf } = await import('../direction');
      expect([dirOf(''), dirOf('شغّل الاختبارات')]).toEqual(['ltr', 'rtl']);
    });

    it('سطر القراءات والبحوث', async () => {
      english();
      const { quietLine } = await import('../toolText');
      const tool = (id: string, kind: string) => ({ type: 'tool', id, kind, name: kind, status: 'done', view: { fullPath: id } }) as never;
      expect(quietLine([tool('a', 'read'), tool('b', 'read'), tool('c', 'search')])).toBe('Read 2 files, searched once');
      expect(quietLine([tool('c', 'search'), tool('d', 'search')])).toBe('Searched twice');
    });
  });
});
