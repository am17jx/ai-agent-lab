import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import { StepList } from '../Steps';
import type { Item, ToolItem } from '../types';

const tool = (extra: Partial<ToolItem>): ToolItem => ({ id: 't', type: 'tool', name: 'Bash', kind: 'command', view: { command: 'npm run dev' }, status: 'done', at: 1, ...extra });
const agent = (extra: Partial<ToolItem>) => tool({ name: 'Agent', kind: 'agent', view: { title: 'دوّر', prompt: 'find' }, ...extra });
const text = (value: string): Item => ({ id: value, type: 'text', text: value, at: 2, parent: 't' });
const render = (item: ToolItem, kids: Item[] = []) => renderToStaticMarkup(<StepList steps={[{ type: 'tool', id: 't', item }]} kids={new Map([['t', kids]])} />);
const times = (html: string, word: string) => html.split(word).length - 1;

describe('أمر بالخلفية', () => {
  test('بعده شغال: معلّم', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) }); // الأيقونة المتحركة تسأل عن تقليل الحركة
    expect(render(tool({ inBackground: true }))).toContain('>بالخلفية<');
    expect(render(tool({}))).not.toContain('بالخلفية');
    vi.unstubAllGlobals();
  });

  test('فشل: ينفتح لوحده على مخرجاته', () => {
    const html = render(tool({ status: 'error', error: 'Exit code 3', result: { output: 'Exit code 3\nboom' } }));
    expect(html).toContain('فشل');
    expect(html).toContain('boom');
  });

  test('مخرجاته مو محفوظة: ما ندّعي إنه ما طلّع شي', () => {
    const lost = render(tool({ status: 'error', result: { output: '', background: true } }));
    expect(lost).toContain('مو محفوظة');
    expect(lost).not.toContain('بدون مخرجات');
    expect(render(tool({ status: 'error', result: { output: '' } }))).toContain('بدون مخرجات');
  });
});

describe('جواب الـ agent الفرعي', () => {
  test('ينعرض مرة وحدة، حتى لو الطويل انقص من نصه', () => {
    const answer = `لكيت ثلاثة ${'س'.repeat(500)}`;
    const opened = (result: string) => render(agent({ status: 'error', result: { text: result } }), [text(answer)]);
    expect(times(opened(answer), 'لكيت ثلاثة')).toBe(1);
    expect(times(opened(`${answer.slice(0, 450)}… محذوف …`), 'لكيت ثلاثة')).toBe(1);
  });

  test('كلامه بين الخطوات يبقى', () => {
    const html = render(agent({ status: 'error', result: { text: 'الجواب' } }), [text('أبدي بالملفات'), text('الجواب')]);
    expect(html).toContain('أبدي بالملفات');
    expect(times(html, 'الجواب')).toBe(1);
  });
});
