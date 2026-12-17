// التقارير: الاستوديو كامل وية SDK وهمي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { GROUPS, TYPES } = require('../lib/studio/reportTypes');
const { roleOf } = require('../lib/studio/roles');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-reports-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function start({ home = fs.mkdtempSync(path.join(tmp, 'home-')), sdk = createFakeSdk(), folder = fs.mkdtempSync(path.join(tmp, 'app-')) } = {}) {
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  const studio = createStudio({ home, loadSdk: async () => sdk, userHome, claudeConfigDir: userHome, idleMs: 0, leadDelay: 5 });
  const server = createApp({ studio }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/studio`;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-agent-lab': '1', 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json() };
  };
  const project = (await api('POST', '/projects', { path: folder })).body;
  const p = (method, url, body) => api(method, `/projects/${project.id}${url}`, body);
  return { studio, sdk, api, p, project, home, folder, base };
}
const saveWith = (q, input) => q.options.mcpServers.report.tools.find((t) => t.name === 'save_report').handler(input);
const listOf = async (s) => (await s.p('GET', '/reports')).body;
const TEXT = '# تقرير\n\nخلاصة.\n\n```mermaid\nflowchart LR\n  A["س"] --> B["ص"]\n```';
// جلسة تحفظ التقرير وتخلص
const writer = (text = TEXT, title = 'وثيقة الهيكلية') => async (message, q) => {
  q.begin(message);
  await saveWith(q, { title, markdown: text });
  q.result({ result: 'خلص التقرير' });
};
const written = async (s, input) => {
  const { status, body } = await s.p('POST', '/reports', input);
  assert.equal(status, 201, JSON.stringify(body));
  await until(async () => (await listOf(s)).runs.every((r) => r.id !== body.id), 'التقرير خلص');
  return body.id;
};

test('الأنواع الجاهزة: كل نوع كامل، وموظفه ومجموعته موجودين', async () => {
  const groups = new Set(GROUPS.map((g) => g.id));
  assert.equal(new Set(TYPES.map((t) => t.id)).size, TYPES.length);
  for (const t of TYPES) {
    assert.ok(groups.has(t.group), t.id);
    assert.ok(roleOf(t.role)?.instructions, t.id);
    assert.ok(t.name && t.standard && t.note && t.ask && t.sections.length >= 3, t.id);
  }
  for (const g of groups) assert.ok(TYPES.some((t) => t.group === g), g);
  const s = await start();
  const { reports } = (await s.api('GET', '/catalog')).body;
  assert.equal(reports.types.length, TYPES.length);
  assert.ok(reports.types.every((t) => !('ask' in t)), 'تعليمات الموظف ما تروح للواجهة');
});

test('لغة السيرفر تتبع الواجهة: الأخطاء والقوائم وأول رسالة بالجلسة', async () => {
  const { tr, setLanguage } = require('../lib/studio/language');
  const s = await start();
  const ask = async (method, url, body, language) => {
    const res = await fetch(`${s.base}${url}`, { method, headers: { 'x-agent-lab': '1', 'content-type': 'application/json', ...(language && { 'x-agent-lab-language': language }) }, body: body && JSON.stringify(body) });
    return res.json();
  };
  try {
    const en = await ask('GET', '/catalog', undefined, 'en');
    assert.deepEqual([en.reports.groups[0].name, en.reports.types[0].name, en.checks[0].name, en.roles[0].name], ['Security', 'Security report', 'Security', 'Front end']);
    for (const list of [en.reports.groups, en.reports.types, en.checks, en.roles]) assert.doesNotMatch(JSON.stringify(list), /[\u0600-\u06FF]/);
    assert.equal((await ask('POST', '/report-types', {}, 'en')).error, 'Write a name for the report');
    assert.equal((await ask('GET', '/nope')).error, "The path doesn't exist", 'بدون هيدر: آخر لغة');
    s.sdk.onMessage = writer();
    await written(s, { type: 'architecture', language: 'en' });
    assert.match(JSON.stringify(s.sdk.queries[0].received[0].message.content), /Report: Architecture document \(arc42\), in English\./);
    assert.equal((await ask('GET', '/catalog', undefined, 'ar')).checks[0].name, 'الأمان');
    await ask('GET', '/catalog', undefined, 'xx');
    assert.equal(tr('عربي', 'English'), 'عربي', 'لغة ما نعرفها ما تغيّر شي');
  } finally {
    setLanguage('ar');
  }
});

test('نوع يكتبه المستخدم: ينحفظ لكل المشاريع، وطلبه يوصل للجلسة، والحذف يخلي تقاريره', async () => {
  const s = await start();
  for (const bad of [{}, { name: 'س' }, { name: ' ', ask: 'x' }, { name: 'س', ask: 'x', sections: 'نص' }, { name: 'س', ask: 'x', shell: 'نعم' }, { name: 'س'.repeat(81), ask: 'x' }, { name: 'س', ask: 'x', sections: Array(21).fill('ق') }]) assert.equal((await s.api('POST', '/report-types', bad)).status, 400);
  const made = await s.api('POST', '/report-types', { name: ' تقرير  الأداء: ١/٢ ', ask: 'دوّر على البطء', sections: ['الخلاصة', ' ', 'الحلول'] });
  assert.equal(made.status, 201);
  const { id } = made.body;
  const typesOf = async (x) => (await x.api('GET', '/catalog')).body.reports.types;
  assert.deepEqual((await typesOf(s)).at(-1), { id, group: 'custom', name: 'تقرير الأداء: ١/٢', standard: '', note: '', sections: ['الخلاصة', 'الحلول'], asks: false, custom: { ask: 'دوّر على البطء' } });

  s.sdk.onMessage = writer();
  const rid = await written(s, { type: id });
  const { options } = s.sdk.queries[0];
  assert.match(options.systemPrompt.append, /<request>\nدوّر على البطء\n<\/request>\nIt has these sections, in this order: "الخلاصة", "الحلول"/);
  assert.ok(options.disallowedTools.includes('Bash'));
  const kept = (await s.p('POST', `/reports/${rid}/export`)).body.path;
  assert.match(kept, /^docs\/reports\/تقرير-الأداء-١-٢-\d{4}-\d\d-\d\d\.md$/);

  assert.equal((await s.api('PUT', `/report-types/${id}`, { name: 'الأداء', ask: 'قيس', shell: true })).status, 200);
  assert.ok(!s.studio.checks.setup(s.project.id, rid).disallowedTools.includes('Bash'));
  assert.equal((await s.api('PUT', '/report-types/architecture', { name: 'س', ask: 'x' })).status, 404, 'الجاهز ما يتعدل');

  assert.equal((await s.api('DELETE', `/report-types/${id}`)).status, 200);
  assert.equal((await s.p('POST', '/reports', { type: id })).status, 400);
  await s.studio.closeAll();
  const again = await start(s);
  assert.equal((await typesOf(again)).at(-1).removed, true);
  assert.match(again.studio.checks.setup(s.project.id, rid).append, /قيس/, 'جلسة التقرير القديم تبقى تعرف شغلها');
  assert.equal((await listOf(again)).reports.length, 1);
});

test('تقرير: جلسة تقرا بس وبدون أوامر، والوثيقة تنحفظ وتنقرا، وما تبين كمحادثة ولا كفحص', async () => {
  const s = await start();
  s.sdk.onMessage = writer();
  const id = await written(s, { type: 'architecture', model: 'haiku', focus: 'السيرفر' });
  const { options } = s.sdk.queries[0];
  assert.equal(options.model, 'haiku');
  for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell']) assert.ok(options.disallowedTools.includes(tool), tool);
  assert.ok(options.allowedTools.includes('mcp__report__*'), 'أداة الحفظ ما تسأل المستخدم');
  assert.match(options.systemPrompt.append, /arc42[\s\S]*Modern Standard Arabic/);

  const { reports, runs } = await listOf(s);
  assert.deepEqual(runs, []);
  assert.deepEqual([reports.length, reports[0].id, reports[0].type, reports[0].title, reports[0].language], [1, id, 'architecture', 'وثيقة الهيكلية', 'ar']);
  assert.equal((await s.p('GET', `/reports/${id}`)).body.markdown, `${TEXT}\n`);
  assert.deepEqual((await s.p('GET', '/chats')).body, []);
  assert.deepEqual((await s.p('GET', '/checks')).body.runs, []);
  assert.deepEqual(fs.readdirSync(s.folder), [], 'ما ينكتب شي بالمشروع');
  assert.equal(s.studio.checks.sessions(s.project.id).get(id).kind, 'report');

  // بعد ما ينطفي البرنامج: التقرير موجود، وجلسته بعدها تعرف شلون تحدّثه
  await s.studio.closeAll();
  const again = await start(s);
  assert.equal((await listOf(again)).reports[0].id, id);
  assert.match(again.studio.checks.setup(s.project.id, id).append, /arc42/);
});

test('تعديل من نفس الجلسة يحدّث نفس التقرير، والنص الملفوف بـ markdown ينفتح', async () => {
  const s = await start();
  s.sdk.onMessage = writer();
  const id = await written(s, { type: 'erd' });
  const first = (await s.p('GET', `/reports/${id}`)).body;
  s.sdk.onMessage = writer('```markdown\n# ثاني\n\nنص\n```', 'ثاني');
  assert.equal((await s.p('POST', `/chats/${id}/messages`, { text: 'عدّله' })).status < 300, true);
  await until(async () => (await s.p('GET', `/reports/${id}`)).body.title === 'ثاني', 'التقرير تحدث');
  const second = (await s.p('GET', `/reports/${id}`)).body;
  assert.deepEqual([second.markdown, second.at], ['# ثاني\n\nنص\n', first.at]);
  assert.equal((await listOf(s)).reports.length, 1);
});

test('تقرير المكتبات والاختبارات يكدر يطلب أوامر، والمشاكل المفتوحة تنعطى لتقرير الأمان', async () => {
  const s = await start();
  await s.p('POST', '/issues', { title: 'سر مكشوف' });
  s.sdk.onMessage = writer();
  await written(s, { type: 'dependencies', language: 'en' });
  await written(s, { type: 'security-review' });
  const [deps, security] = s.sdk.queries.map((q) => q.options);
  assert.ok(!deps.disallowedTools.includes('Bash') && deps.disallowedTools.includes('Write'));
  assert.match(deps.systemPrompt.append, /Write it in English/);
  assert.ok(security.disallowedTools.includes('Bash'));
  assert.match(security.systemPrompt.append, /سر مكشوف/);
  assert.doesNotMatch(deps.systemPrompt.append, /سر مكشوف/);
});

test('خلص بدون ما يحفظ: خطأ يبين. ونفس النوع ما ينعاد وهو ينكتب، والمدخلات الغلط تنرفض', async () => {
  const s = await start();
  s.sdk.onMessage = (message, q) => q.begin(message);
  const { body } = await s.p('POST', '/reports', { type: 'c4' });
  await until(() => s.sdk.queries.length === 1, 'الجلسة بدت');
  assert.equal((await s.p('POST', '/reports', { type: 'c4' })).status, 409);
  for (const bad of [{}, { type: 'nope' }, { type: 'erd', language: 'fr' }, { type: 'erd', language: 'toString' }, { type: 'erd', focus: 'س'.repeat(2001) }]) assert.equal((await s.p('POST', '/reports', bad)).status, 400);
  s.sdk.queries[0].result({ result: 'ما لكيت شي' });
  await until(async () => (await listOf(s)).runs[0].status === 'error', 'يبين كخطأ');
  assert.match((await listOf(s)).runs[0].error, /بدون ما يحفظ/);
  // محاولة فاشلة تنشال من القائمة
  assert.equal((await s.p('DELETE', `/reports/${body.id}`)).status, 200);
  assert.deepEqual((await listOf(s)).runs, []);
  assert.equal((await s.p('DELETE', `/reports/${body.id}`)).status, 404);
});

test('نسخة بالمشروع: ما تنكتب فوك ملف موجود، والحذف يشيل التقرير ويخلي النسخة', async () => {
  const s = await start();
  s.sdk.onMessage = writer();
  const id = await written(s, { type: 'srs' });
  const one = (await s.p('POST', `/reports/${id}/export`)).body.path;
  const two = (await s.p('POST', `/reports/${id}/export`)).body.path;
  assert.match(one, /^docs\/reports\/srs-\d{4}-\d\d-\d\d\.md$/);
  assert.equal(two, one.replace('.md', '-2.md'));
  assert.equal(fs.readFileSync(path.join(s.folder, one), 'utf8'), `${TEXT}\n`);

  assert.equal((await s.p('DELETE', `/reports/${id}`)).status, 200);
  assert.deepEqual(await listOf(s), { reports: [], runs: [] });
  assert.equal((await s.p('GET', `/reports/${id}`)).status, 404);
  assert.ok(fs.existsSync(path.join(s.folder, one)));
  assert.deepEqual(fs.readdirSync(path.join(s.home, 'reports', s.project.id)), []);
});

test('docs يأشر لبرا المشروع: ما ينكتب بيه شي', async () => {
  const s = await start();
  s.sdk.onMessage = writer();
  const id = await written(s, { type: 'srs' });
  const outside = fs.mkdtempSync(path.join(tmp, 'outside-'));
  fs.symlinkSync(outside, path.join(s.folder, 'docs'), 'junction');
  assert.ok((await s.p('POST', `/reports/${id}/export`)).status >= 400);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('مخطط بيه غلط: التقرير ينحفظ، والـ Agent يعرف يا مخطط وشنو الغلط', async () => {
  const s = await start();
  let first;
  let second;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    first = await saveWith(q, { title: 'س', markdown: `${TEXT}\n\n\`\`\`mermaid\nflowchart LR\n  A["س" --> B[x]\n\`\`\`` });
    assert.equal((await listOf(s)).reports.length, 1);
    second = await saveWith(q, { title: 'س', markdown: TEXT });
    q.result({ result: 'خلص' });
  };
  await written(s, { type: 'c4' });
  assert.equal(first.isError, true);
  assert.match(first.content[0].text, /1 of its diagrams[\s\S]*Diagram 2: [\s\S]*line 2/);
  assert.equal(second.isError, undefined);
});

test('حذف تقرير جلسته ما عادت موجودة', async () => {
  const s = await start();
  s.sdk.onMessage = writer();
  const id = await written(s, { type: 'srs' });
  await s.studio.closeAll();
  const again = await start({ home: s.home, folder: s.folder }); // SDK جديد: ما يعرف الجلسة
  assert.equal((await again.p('DELETE', `/reports/${id}`)).status, 200);
  assert.deepEqual((await listOf(again)).reports, []);
});
