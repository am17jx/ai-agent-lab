import { expect, test } from 'vitest';
import { modelName, noticeText, planName, teamReason } from '../text';
import { askLine, liveLabel, quietLine, toolLine } from '../toolText';
import type { ChatState, Item, ModelInfo, NoticeItem, RequestCard, ToolItem, ToolKind, ToolView } from '../types';

const tool = (kind: ToolKind, view: ToolView | null, extra: Partial<ToolItem> = {}): ToolItem => ({ id: 't', type: 'tool', name: kind, kind, view, status: 'done', at: 1, ...extra });
const say = (item: ToolItem) => {
  const { verb, target, detail } = toolLine(item);
  return [verb, target, detail].filter(Boolean).join(' | ');
};

test('سطر كل أداة', () => {
  expect(say(tool('read', { path: 'src/a.ts' }, { result: { lines: 120 } }))).toBe('قرا | src/a.ts | 120 سطر');
  expect(say(tool('edit', { path: 'src/a.ts', change: 'update', added: 4, removed: 2 }))).toBe('عدّل | src/a.ts | +4 −2');
  expect(say(tool('edit', { path: 'b.ts', change: 'create', added: 9, removed: 0 }, { status: 'running' }))).toBe('يكتب | b.ts | +9');
  expect(say(tool('command', { command: 'npm test', title: 'يشغّل الاختبارات' }, { ms: 4200 }))).toBe('شغّل | يشغّل الاختبارات | 4.2 ث');
  expect(say(tool('command', { command: 'npm test', title: '' }, { ms: 40 }))).toBe('شغّل | npm test');
  expect(say(tool('search', { mode: 'content', pattern: 'TODO' }, { result: { count: 0 } }))).toBe('بحث عن | TODO | ما لقى شي');
  expect(say(tool('search', { mode: 'files', pattern: '**/*.ts' }, { result: { count: 12, unit: 'files' } }))).toBe('دوّر ملفات | **/*.ts | 12 ملف');
  expect(say(tool('web', { url: 'https://www.example.com/docs', query: '' }))).toBe('فتح صفحة | example.com/docs');
  expect(say(tool('agent', { title: 'يفحص الأمان' }, { result: { tools: 5, tokens: 12_400, ms: 61_000 } }))).toBe('كلّف agent فرعي | يفحص الأمان | 5 خطوات · 12K توكن · 1 د 1 ث');
  expect(say(tool('mcp', { server: 'GitHub', tool: 'create_issue' }))).toBe('استخدم | GitHub › create_issue');
});

test('الأداة بعدها تنكتب: الفعل والتلميح اللي وصل', () => {
  expect(say(tool('edit', null, { status: 'preparing', hint: 'src/big.ts' }))).toBe('يعدّل | src/big.ts');
  expect(say(tool('command', null, { status: 'preparing' }))).toBe('يشغّل');
});

test('ملف برا المشروع ينعرض بس ما ينفتح', () => {
  expect(toolLine(tool('read', { path: 'src/a.ts' })).path).toBe('src/a.ts');
  expect(toolLine(tool('read', { path: 'C:/Users/x/.bashrc' })).path).toBeUndefined();
});

test('أدوات الفريق تنقرا كجملة', () => {
  expect(say(tool('team', { action: 'send_message', input: { to: 'lead', message: 'خلصت\nتفاصيل' } }))).toBe('كتب إلى القائد | خلصت');
  expect(say(tool('team', { action: 'add_tasks', input: { tasks: [{ title: 'أ' }, { title: 'ب' }] } }))).toBe('وزّع مهمتين | أ، ب');
  expect(say(tool('team', { action: 'update_task', input: { task_id: 't1', status: 'completed', result: 'تمام' } }))).toBe('خلّص المهمة | t1 — تمام');
  expect(say(tool('team', { action: 'finish_team', input: {} }))).toBe('أنهى شغل الفريق');
});

test('القراءات المتتالية: نفس الملف ينحسب مرة', () => {
  const read = (fullPath: string, extra = {}) => tool('read', { fullPath }, extra);
  expect(quietLine([read('a'), read('b'), read('a'), tool('search', {})])).toBe('قرا ملفين، وبحث مرة');
  expect(quietLine([tool('search', {}), tool('search', {}), tool('search', {}, { status: 'running' })])).toBe('يبحث 3 مرات');
});

test('التنبيهات: خطأ معروف إله حل، والمجهول يبين تفصيله', () => {
  const notice = (code: string | undefined, text = 'raw'): NoticeItem => ({ id: 'n', type: 'notice', level: 'error', text, code, at: 1 });
  expect(noticeText(notice('authentication_failed')).text).toContain('/login');
  expect(noticeText(notice('unknown'))).toEqual({ text: 'صار خطأ وية Claude.', detail: 'raw' });
  expect(noticeText(notice(undefined, 'سطر'))).toEqual({ text: 'سطر' });
  const now = new Date('2026-12-16T15:00:00').getTime();
  const limits = { status: 'rejected', resetsAt: null, at: now, windows: [{ id: 'five_hour', used: 1, resetsAt: Date.now() + 3600_000 }] };
  expect(noticeText(notice('rate_limit'), limits).text).toMatch(/^وصلت حد الاستخدام مال اشتراكك\. يرجع /);
  expect(noticeText(notice('rate_limit'), null).text).toBe('وصلت حد الاستخدام مال اشتراكك.');
});

test('سبب توقف الفريق، واسم الاشتراك', () => {
  expect(teamReason({ code: 'user_stopped', member: 'سارة' })).toContain('سارة');
  expect(teamReason({ code: 'member_error', member: 'lead', text: 'انقطع' })).toContain('القائد وقف بخطأ: انقطع');
  expect(teamReason(null)).toBe('');
  expect([planName('max'), planName('Claude Max'), planName('')]).toEqual(['Max', 'Max', '']);
});

test('السطر الحي: يطابق اللي يصير بالمحادثة', () => {
  const live = (items: Item[], state: Partial<ChatState> = {}) => liveLabel({ status: 'running', tasks: [], items, retry: null, compacting: false, ...state } as ChatState, 1000);
  const reading = tool('read', null, { status: 'running' });
  expect(live([])).toBe('يفكر');
  expect(live([reading])).toBe('يشتغل');
  expect(live([tool('edit', null, { status: 'preparing' })])).toBe('يشتغل');
  expect(live([reading, tool('read', {}, { id: 't2' })])).toBe('يشتغل'); // أدوات سوا: الأخيرة خلصت واللي قبلها بعدها
  expect(live([tool('read', {})])).toBe('يفكر');
  expect(live([{ id: 'x', type: 'text', text: 'جو', streaming: true, at: 1 }])).toBe('يكتب');
  expect(live([tool('agent', {}, { status: 'running' }), tool('read', null, { parent: 't', status: 'running' })])).toBe('ينتظر الـ agent الفرعي يخلّص');
  expect(live([reading], { tasks: [{ id: '1', title: 'اختبر', active: 'يختبر', status: 'in_progress' }] })).toBe('يختبر');
  expect(live([reading], { status: 'waiting' })).toBe('ينتظر قرارك');
  expect(live([], { status: 'starting' })).toBe('يجهّز نفسه');
  expect(live([], { compacting: true })).toBe('يلخّص القديم حتى تفضى الذاكرة');
  expect(live([], { retry: { attempt: 2, max: 10, until: 5200, code: 'overloaded' } })).toBe('سيرفرات Claude مزدحمة. يعيد المحاولة بعد 5 ث (2 من 10)');
});

test('بطاقة الموافقة: شنو يريد يسوي وعلى شنو', () => {
  const ask = (kind: ToolKind, view: ToolView, name = kind as string) => {
    const { title, target, code } = askLine({ kind, view, tool: name } as RequestCard);
    return [title, target, code];
  };
  expect(ask('edit', { path: 'src/a.ts', change: 'create' })).toEqual(['يريد يكتب ملف جديد', 'src/a.ts', true]);
  expect(ask('edit', { path: 'src/a.ts', change: 'update' })).toEqual(['يريد يعدّل ملف', 'src/a.ts', true]);
  expect(ask('command', { command: 'npm test', title: 'يشغّل الاختبارات' })).toEqual(['يريد يشغّل أمر', 'يشغّل الاختبارات', false]);
  expect(ask('web', { url: 'https://example.com' })).toEqual(['يريد يفتح صفحة', 'https://example.com', true]);
  expect(ask('web', { query: 'طقس بغداد' })).toEqual(['يريد يبحث بالويب عن', 'طقس بغداد', false]);
  expect(ask('mcp', { server: 'GitHub', tool: 'create_issue' })).toEqual(['يريد يستخدم أداة خارجية', 'GitHub › create_issue', true]);
  expect(ask('other', {}, 'NewTool')).toEqual(['يريد يستخدم أداة', 'NewTool', true]);
});

test('اسم الموديل: الافتراضي يبين باسمه الفعلي، والمجهول بكوده', () => {
  const model = (value: string, name: string, resolved: string) => ({ value, name, resolved }) as ModelInfo;
  const models = [model('default', 'Default', 'claude-opus-5-5'), model('opus', 'Opus 5.5', 'claude-opus-5-5'), model('haiku', 'Haiku 5.5', 'claude-haiku-5-5')];
  expect([modelName('default', models), modelName('haiku', models), modelName('claude-x', models)]).toEqual(['Opus 5.5', 'Haiku 5.5', 'claude-x']);
  expect(modelName('default', [])).toBe('الافتراضي');
});
