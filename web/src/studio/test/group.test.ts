import { expect, test } from 'vitest';
import { editedFiles, sameEdits } from '../edits';
import { groupItems, lastPrompt, sameSteps, type Block, type Step } from '../group';
import type { Item, ToolItem, ToolKind } from '../types';

let n = 0;
const tool = (kind: ToolKind, extra: Partial<ToolItem> = {}): ToolItem => ({ id: `t${++n}`, type: 'tool', name: kind, kind, view: { fullPath: `/f${n}` }, status: 'done', at: 1, ...extra });
const user = (text = 'x', extra = {}): Item => ({ id: `u${++n}`, type: 'user', uuid: `u${n}`, text, images: 0, at: 1, ...extra });
const text = (extra = {}): Item => ({ id: `x${++n}`, type: 'text', text: 'جواب', at: 1, ...extra });
const note = (): Item => ({ id: `n${++n}`, type: 'note', text: 'ملاحظة', at: 1 });
const turn = (): Item => ({ id: `turn${++n}`, type: 'turn', ok: true, stopped: false, at: 1 });

const shape = (blocks: Block[]) => blocks.map((b) => (b.type === 'steps' ? b.steps.map((s) => (s.type === 'quiet' ? `quiet×${s.items.length}` : s.type === 'note' ? 'note' : s.item.kind)) : b.type));

test('الأدوات بين الأجوبة تنجمع بقسم واحد، والقراءات المتتالية بسطر واحد', () => {
  const { blocks } = groupItems([user(), note(), tool('read'), tool('search'), tool('read'), tool('edit'), tool('read'), text(), tool('command'), text()]);
  expect(shape(blocks)).toEqual(['user', ['note', 'quiet×3', 'edit', 'read'], 'text', ['command'], 'text']);
});

test('قراءة فاشلة ما تنخفي ضمن المجموعة', () => {
  const { blocks } = groupItems([tool('read'), tool('read', { status: 'error' }), tool('read')]);
  expect(shape(blocks)).toEqual([['read', 'read', 'read']]);
});

test('رقم القسم يبقى ثابت لما يكبر، حتى المكوّن ما ينبني من جديد', () => {
  const items = [tool('read'), tool('read')];
  const first = groupItems(items).blocks[0];
  const second = groupItems([...items, tool('read'), tool('edit')]).blocks[0];
  expect(second.id).toBe(first.id);
  if (first.type !== 'steps' || second.type !== 'steps') throw new Error('مو خطوات');
  expect(second.steps[0].id).toBe(first.steps[0].id);
});

test('شغل الـ agent الفرعي يروح داخل أداته، مو بين خطوات المحادثة', () => {
  const agent = tool('agent');
  const { blocks, children } = groupItems([agent, tool('read', { parent: agent.id }), text({ parent: agent.id }), tool('read')]);
  expect(shape(blocks)).toEqual([['agent', 'read']]);
  expect(children.get(agent.id)).toHaveLength(2);
});

test('نهاية الجولة تعرف كم ملف تغيّر بيها، بدون تكرار وبدون الجولات اللي قبلها', () => {
  const same = { view: { fullPath: '/same' } };
  const { blocks } = groupItems([user(), tool('edit', same), turn(), user(), tool('edit', same), tool('edit', same), tool('edit'), tool('edit', { status: 'denied' }), turn()]);
  expect(blocks.filter((b) => b.type === 'turn').map((b) => b.type === 'turn' && b.files.length)).toEqual([1, 2]);
});

test('رسالة وصلت بنص الجولة: الملفات اللي تغيّرت قبلها تبقى محسوبة', () => {
  const { blocks } = groupItems([user(), tool('edit'), user('وبعدها هذا', { mid: true }), tool('edit'), turn()]);
  const last = blocks.at(-1)!;
  expect(last.type === 'turn' && last.files.length).toBe(2);
});

test('جولات من التاريخ بدون سطر نهاية: ملفات كل جولة قبل الرسالة اللي بعدها، والأخيرة تبقى للآخر', () => {
  const edit = (path: string, extra = {}) => tool('edit', { view: { path, fullPath: `/p/${path}`, change: 'update', added: 2, removed: 1, ...extra } });
  const { blocks, rest } = groupItems([user(), edit('a.ts', { change: 'create' }), edit('a.ts'), text(), user(), text(), user('تنتظر', { queued: true }), edit('b.ts')]);
  expect(shape(blocks)).toEqual(['user', ['edit', 'edit'], 'text', 'files', 'user', 'text', 'user', ['edit']]);
  const files = blocks.find((b) => b.type === 'files')!;
  expect(files.type === 'files' && files.files.map((f) => [f.file, f.inside, f.edits.length])).toEqual([[{ path: 'a.ts', status: 'added', added: 4, removed: 2 }, true, 2]]);
  expect(rest.map((f) => f.file.path)).toEqual(['b.ts']);
});

test('ملف برا المشروع ينعرض كوده، بس ما ينفتح باللوحة', () => {
  const [file] = editedFiles([tool('edit', { view: { path: '', fullPath: '/برا/x.ts' } })]);
  expect([file.file.path, file.inside]).toEqual(['/برا/x.ts', false]);
});

test('الكرت ما يترسم من جديد إلا إذا تغيّر تعديل', () => {
  const items = [tool('edit'), tool('edit')];
  expect(sameEdits(editedFiles(items), editedFiles([...items]))).toBe(true);
  expect(sameEdits(editedFiles(items), editedFiles([...items, tool('edit')]))).toBe(false);
});

test('جولة انقطعت بدون نهاية: ملفاتها ما تنحسب على الجولة الجاية', () => {
  const { blocks } = groupItems([user(), tool('edit'), user(), tool('edit'), turn()]);
  const last = blocks.at(-1)!;
  expect(last.type === 'turn' && last.files.length).toBe(1);
});

test('sameSteps: نفس العناصر = ما يترسم، وعنصر تبدّل = يترسم', () => {
  const a = tool('read');
  const b = tool('read');
  const steps = (items: Item[]) => (groupItems(items).blocks[0] as { steps: Step[] }).steps;
  expect(sameSteps(steps([a, b]), steps([a, b]))).toBe(true);
  expect(sameSteps(steps([a, b]), steps([a, { ...b }]))).toBe(false);
  expect(sameSteps(steps([a]), steps([a, b]))).toBe(false);
});

test('آخر طلب: الرسالة اللي تنتظر بالطابور ما تنحسب', () => {
  const first = user('أول');
  expect(lastPrompt([first, text(), user('ثاني', { queued: true })])).toBe(first);
});
