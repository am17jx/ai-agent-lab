// اختبارات الفريق المستقل (lib/team.js) بـ agents وهمية: القائد يسوي الأدوار، وبعدين يوزع الشغل لحد done
// حماية: لو تسرّب وكيل حقيقي للاختبار، يفشل بصوت عالي لأن أمر claude غير موجود بالـ PATH
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { runTeam, parseRoles, TEAM_MAX_TURNS, EDITOR_TIMEOUT_MS } = require('../lib/team');

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function tmpRunsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-test-'));
  tmpDirs.push(dir);
  return dir;
}
const readLogs = (dir) => fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

const ROLES = 'developer: يكتب الكود\ntester: يحلل حالات الاختبار';
const MEMBERS = [{ id: 'developer', role: 'يكتب الكود' }, { id: 'tester', role: 'يحلل حالات الاختبار' }];

// القائد يتبع خطة: الاستدعاء رقم n يرجع القرار رقم n (وآخر قرار يتكرر)
const leadPlan = (decisions) => (inputs, n) => decisions[Math.min(n, decisions.length) - 1];

// agents وهمية تسجل كل استدعاء. العضو يرجع دوره ومهمته، حتى نشوف منو اشتغل
function teamAgents({ lead, roles = ROLES, member, editor } = {}) {
  const calls = [];
  const counts = {};
  const behaviour = {
    team_planner: () => ({ roles }),
    team_lead: lead,
    team_member: member ?? (({ role, task }) => ({ result: `${role}: ${task}` })),
    team_editor: editor ?? (() => ({ files: null })),
  };
  const agents = Object.fromEntries(Object.entries(behaviour).map(([id, fn]) => [id, async (inputs, options) => {
    counts[id] = (counts[id] ?? 0) + 1;
    calls.push({ agent: id, inputs: structuredClone(inputs), options });
    return fn(inputs, counts[id]);
  }]));
  return { agents, calls, counts };
}

const play = (agents, input = { goal: 'صلّح الخطأ', size: 2 }, runsDir = tmpRunsDir()) =>
  runTeam(input, { agents, runsDir, log() {} });

describe('الفريق', () => {
  test('القائد يسوي الأدوار، ويختار developer ثم tester ثم done: المحادثة صحيحة، وتنحفظ بعد كل رسالة', async () => {
    const runsDir = tmpRunsDir();
    let savedWhileRunning;
    const { agents, calls } = teamAgents({
      lead: leadPlan([{ next: 'developer', task: 'اكتب الدالة' }, { next: 'tester', task: 'حلل الحالات' }, { next: 'done', result: 'الحل النهائي' }]),
      member: ({ role, task }) => {
        savedWhileRunning = readLogs(runsDir)[0].steps[0].conversation.length;
        return { result: `${role}: ${task}` };
      },
    });
    const run = await play(agents, { goal: '  صلّح الخطأ  ', size: 2 }, runsDir);

    assert.equal(run.status, 'completed');
    assert.deepEqual(calls.map((c) => c.agent), ['team_planner', 'team_lead', 'team_member', 'team_lead', 'team_member', 'team_lead']);
    assert.deepEqual(calls[0].inputs, { goal: 'صلّح الخطأ', size: 2, files: '' }, 'القائد يستلم الهدف والعدد حتى يسوي الأدوار');
    assert.deepEqual(calls[1].inputs, { goal: 'صلّح الخطأ', members: MEMBERS, files: [], history: [] });

    const [log] = readLogs(runsDir);
    assert.equal(log.kind, 'team');
    assert.deepEqual(log.input, { goal: 'صلّح الخطأ', size: 2 });
    assert.deepEqual(log.output, { result: 'الحل النهائي', turns: 3 });
    assert.ok(log.finishedAt);
    const [entry] = log.steps;
    assert.equal(entry.status, 'succeeded');
    assert.equal(entry.lead, 'team_lead');
    assert.equal(entry.maxTurns, TEAM_MAX_TURNS);
    assert.deepEqual(entry.members, MEMBERS);
    assert.deepEqual(entry.conversation, [
      { from: 'team_lead', to: 'developer', text: 'اكتب الدالة' },
      { from: 'developer', to: 'team_lead', text: 'يكتب الكود: اكتب الدالة' },
      { from: 'team_lead', to: 'tester', text: 'حلل الحالات' },
      { from: 'tester', to: 'team_lead', text: 'يحلل حالات الاختبار: حلل الحالات' },
      { from: 'team_lead', to: 'done', text: 'الحل النهائي' },
    ]);
    assert.equal(savedWhileRunning, 3, 'السجل انحفظ بعد كل رسالة، قبل ما يخلص الفريق');
  });

  test('العضو يستلم دوره والهدف والمهمة، و history فيه الجولات السابقة', async () => {
    const { agents, calls } = teamAgents({
      lead: leadPlan([{ next: 'developer', task: 'اكتب الدالة' }, { next: 'tester', task: 'حلل الحالات' }, { next: 'done', result: 'تم' }]),
    });
    await play(agents);
    const tester = calls.filter((c) => c.agent === 'team_member')[1];
    assert.deepEqual(tester.inputs, {
      role: 'يحلل حالات الاختبار',
      goal: 'صلّح الخطأ',
      task: 'حلل الحالات',
      files: '',
      history: [
        { from: 'team_lead', to: 'developer', text: 'اكتب الدالة' },
        { from: 'developer', to: 'team_lead', text: 'يكتب الكود: اكتب الدالة' },
        { from: 'team_lead', to: 'tester', text: 'حلل الحالات' },
      ],
    });
  });

  test('next غير مسموح: تنحسب جولة، وملاحظة بالمحادثة، ويكمل بدون ما يفشل', async () => {
    const runsDir = tmpRunsDir();
    const { agents, calls } = teamAgents({ lead: leadPlan([{ next: 'designer', task: 'ارسم' }, { next: 'done', result: 'خلص' }]) });
    const run = await play(agents, undefined, runsDir);

    assert.equal(run.status, 'completed');
    assert.deepEqual(calls.map((c) => c.agent), ['team_planner', 'team_lead', 'team_lead'], 'ما انستدعى أي عضو');
    const [entry] = readLogs(runsDir)[0].steps;
    assert.deepEqual(entry.output, { result: 'خلص', turns: 2 });
    assert.equal(entry.conversation[0].from, 'system');
    assert.equal(entry.conversation[0].text, 'next غير مسموح: "designer". المسموح: developer، tester، done');
    assert.deepEqual(calls[2].inputs.history, [entry.conversation[0]], 'القائد يشوف الملاحظة بالجولة اللي بعدها');
  });

  test('مع ملفات: بعد done، team_editor يستلم الملفات والمحادثة كلها، و edits بيه بس اللي تغيّر. وبدون ملفات ما ينستدعى', async () => {
    const runsDir = tmpRunsDir();
    // 6 جولات أعضاء = 12 رسالة، أكثر من آخر 10 اللي يشوفها القائد
    const plan = Array.from({ length: 6 }, (_, i) => ({ next: i % 2 ? 'tester' : 'developer', task: `مهمة ${i + 1}` }));
    const { agents, calls } = teamAgents({
      lead: leadPlan([...plan, { next: 'done', result: 'صلّحنا a.js' }]),
      editor: () => ({ files: '<file name="a.js">\nlet a = 2;\n</file>\n\n<file name="b.js">\nlet b = 1;\n</file>\n\n<file name="new.js">\nx\n</file>' }),
    });
    const files = [{ name: 'a.js', content: 'let a = 1;' }, { name: 'b.js', content: 'let b = 1;' }];
    const run = await play(agents, { goal: 'صلّح', size: 2, files }, runsDir);

    assert.equal(run.status, 'completed');
    assert.equal(calls.at(-1).agent, 'team_editor', 'آخر استدعاء، بعد done');
    const editorInputs = calls.at(-1).inputs;
    assert.equal(editorInputs.files, '<file name="a.js">\nlet a = 1;\n</file>\n\n<file name="b.js">\nlet b = 1;\n</file>');
    assert.equal(editorInputs.result, 'صلّحنا a.js');
    assert.equal(editorInputs.history.length, 13, 'المحادثة كلها مع رسالة done');
    assert.deepEqual(calls.at(-1).options, { timeoutMs: EDITOR_TIMEOUT_MS }, 'مهلة أطول للمحرر');
    assert.equal(calls[0].options, undefined, 'الباقين بالمهلة الافتراضية');
    const [entry] = readLogs(runsDir)[0].steps;
    assert.equal(entry.editor, 'team_editor');
    assert.deepEqual(entry.output, { result: 'صلّحنا a.js', turns: 7, edits: [{ name: 'a.js', content: 'let a = 2;' }] }, 'b.js ما تغيّر، و new.js مو من الملفات');

    const noFiles = teamAgents({ lead: leadPlan([{ next: 'done', result: 'تم' }]) });
    const plain = await play(noFiles.agents);
    assert.deepEqual(noFiles.calls.map((c) => c.agent), ['team_planner', 'team_lead']);
    assert.deepEqual(plain.output, { result: 'تم', turns: 1 });
    assert.equal(plain.steps[0].editor, undefined);
  });

  test('team_editor فشل: نتيجة الفريق تبقى والتنفيذ ينجح، وسبب الفشل بـ editsError', async () => {
    const runsDir = tmpRunsDir();
    const { agents } = teamAgents({
      lead: leadPlan([{ next: 'developer', task: 'صلّح' }, { next: 'done', result: 'صلّحنا a.js' }]),
      editor: () => {
        throw new Error('انتهت المهلة (120 ثانية)');
      },
    });
    const run = await play(agents, { goal: 'صلّح', size: 2, files: [{ name: 'a.js', content: 'let a = 1;' }] }, runsDir);

    assert.equal(run.status, 'completed');
    const [log] = readLogs(runsDir);
    assert.equal(log.steps[0].status, 'succeeded');
    assert.deepEqual(log.output, { result: 'صلّحنا a.js', turns: 2, edits: [], editsError: 'انتهت المهلة (120 ثانية)' });
    assert.equal(log.steps[0].conversation.at(-1).text, 'صلّحنا a.js', 'المحادثة كاملة، والتعديل يبين بيها');
  });

  test('رد المحرر ما انقرا: ينحفظ كامل بـ editsRaw (بيه الملفات)', async () => {
    const files = [{ name: 'a.js', content: 'let a = 1;' }];
    const lead = leadPlan([{ next: 'done', result: 'تم' }]);
    // JSON خربان من claude: runConfiguredAgent يرمي ووياه raw
    const broken = teamAgents({ lead, editor: () => { throw Object.assign(new Error('Unexpected token'), { raw: '{"files": "<file name=\\"a.js\\">' }); } });
    const run = await play(broken.agents, { goal: 'صلّح', size: 2, files });
    assert.equal(run.output.editsError, 'Unexpected token');
    assert.equal(run.output.editsRaw, '{"files": "<file name=\\"a.js\\">');
    // رد وصل بس ما ينقرا بأمان (الملف ما ينتهي بـ </file>)
    const cut = teamAgents({ lead, editor: () => ({ files: '<file name="a.js">\nlet a = 2;' }) });
    const cutRun = await play(cut.agents, { goal: 'صلّح', size: 2, files });
    assert.match(cutRun.output.editsError, /ما ينتهي بـ <\/file>/);
    assert.equal(cutRun.output.editsRaw, '<file name="a.js">\nlet a = 2;');
    assert.deepEqual(cutRun.output.edits, []);
  });

  test('done بدون result، أو عضو بدون task: ملاحظة بالمحادثة، وما ينستدعى العضو، وما ينحفظ نص null', async () => {
    const runsDir = tmpRunsDir();
    const { agents, calls } = teamAgents({
      lead: leadPlan([{ next: 'done', task: null, result: null }, { next: 'tester', task: null, result: null }, { next: 'done', result: 'خلص' }]),
    });
    const run = await play(agents, undefined, runsDir);

    assert.equal(run.status, 'completed');
    assert.deepEqual(calls.map((c) => c.agent), ['team_planner', 'team_lead', 'team_lead', 'team_lead'], 'ما انستدعى أي عضو');
    const [entry] = readLogs(runsDir)[0].steps;
    assert.deepEqual(entry.output, { result: 'خلص', turns: 3 });
    assert.deepEqual(entry.conversation, [
      { from: 'system', to: 'team_lead', text: 'done بدون result: لازم النتيجة النهائية نص' },
      { from: 'system', to: 'team_lead', text: 'ما فيه task لـ tester: لازم مهمة نص' },
      { from: 'team_lead', to: 'done', text: 'خلص' },
    ]);
  });

  test('الجولات تخلص بدون done: التنفيذ يفشل برسالة واضحة، والقائد انستدعى بعدد الجولات، وآخر 10 رسائل بس تنرسل', async () => {
    const runsDir = tmpRunsDir();
    const { agents, calls, counts } = teamAgents({ lead: leadPlan([{ next: 'developer', task: 'كمّل' }]) });
    await assert.rejects(play(agents, undefined, runsDir), new RegExp(`الفريق ما خلص خلال ${TEAM_MAX_TURNS} جولات`));

    assert.equal(counts.team_lead, TEAM_MAX_TURNS);
    const log = readLogs(runsDir)[0];
    assert.equal(log.status, 'failed');
    assert.match(log.error, /القائد ما قال done/);
    assert.equal(log.steps[0].status, 'failed');
    const { conversation } = log.steps[0];
    assert.equal(conversation.length, TEAM_MAX_TURNS * 2);
    const lastMember = calls.filter((c) => c.agent === 'team_member').at(-1);
    assert.deepEqual(lastMember.inputs.history, conversation.slice(-11, -1));
    assert.equal(calls.filter((c) => c.agent === 'team_lead').at(-1).inputs.history.length, 10);
  });

  test('أدوار غلط من القائد: التنفيذ يفشل قبل أي جولة، والجواب الخام ينحفظ', async () => {
    const runsDir = tmpRunsDir();
    const { agents, counts } = teamAgents({ roles: 'developer: يكتب الكود', lead: leadPlan([{ next: 'done', result: 'x' }]) });
    await assert.rejects(play(agents, undefined, runsDir), /القائد ما سوّى أدوار صحيحة: طلبنا 2 وطلع 1/);
    assert.equal(counts.team_lead, undefined);
    const [entry] = readLogs(runsDir)[0].steps;
    assert.equal(entry.raw, 'developer: يكتب الكود');
  });

  test('مدخلات غلط: ترجع INVALID_INPUT قبل أي Agent، وما ينحفظ سجل', async () => {
    for (const input of [{ goal: '  ', size: 2 }, { goal: 'x', size: 0 }, { goal: 'x', size: 6 }, { goal: 'x', size: 2.5 }, { goal: 'x', size: '3' }, {}]) {
      const runsDir = tmpRunsDir();
      const { agents, calls } = teamAgents({ lead: leadPlan([{ next: 'done', result: 'x' }]) });
      await assert.rejects(play(agents, input, runsDir), (err) => err.code === 'INVALID_INPUT', JSON.stringify(input));
      assert.equal(calls.length, 0);
      assert.deepEqual(fs.readdirSync(runsDir), []);
    }
  });
});

describe('parseRoles', () => {
  test('سطر لكل عضو، والشرطة أو الرقم ببداية السطر تنقبل', () => {
    assert.deepEqual(parseRoles('- developer: يكتب الكود\n\n2. tester :  يحلل', 2), [
      { id: 'developer', role: 'يكتب الكود' },
      { id: 'tester', role: 'يحلل' },
    ]);
  });

  test('عدد غلط، أو سطر بدون شكل "id: الدور"، أو id محجوز أو مكرر: خطأ', () => {
    assert.throws(() => parseRoles('a: x\nb: y', 3), /طلبنا 3 وطلع 2/);
    assert.throws(() => parseRoles('Developer: x', 1), /كل سطر لازم يكون "id: الدور"/);
    assert.throws(() => parseRoles('مطور: x', 1), /كل سطر لازم يكون/);
    assert.throws(() => parseRoles('team_lead: x', 1), /الـ id team_lead محجوز/);
    assert.throws(() => parseRoles('done: x', 1), /محجوز/);
    assert.throws(() => parseRoles('team_editor: x', 1), /الـ id team_editor محجوز/, 'الواجهة تعرض team_editor يكتب الملفات');
    assert.throws(() => parseRoles('a: x\na: y', 2), /فيه id مكرر/);
  });
});

describe('الأمان', () => {
  test('الاختبارات ما حمّلت askClaude ولا registry الحقيقي', () => {
    const loaded = Object.keys(require.cache);
    assert.ok(!loaded.some((f) => /askClaude|agents[\\/]registry/.test(f)), 'تسرّب وكيل حقيقي للاختبار');
  });
});
