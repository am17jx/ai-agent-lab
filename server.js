// سيرفر HTTP بسيط فوق المحرك. يسمع على 127.0.0.1 فقط (مو على الشبكة)، وبدون cors:
// الواجهة توصله عن طريق proxy من Vite.
// الاستخدام: node server.js   (المنفذ من PORT، الافتراضي 3000)
const express = require('express');
const { runWorkflow, resumeRun, pendingApproval, loadRegistries } = require('./lib/engine');
const { loadRun, listRuns } = require('./lib/runLogger');
const { runTeam, TEAM_AGENT_IDS } = require('./lib/team');
const { loadWorkflow, listWorkflows, saveWorkflow, deleteWorkflow } = require('./lib/workflows');
const { loadAgentConfig, listAgentConfigs, saveAgentConfig } = require('./agents/registry');
const { runConfiguredAgent } = require('./lib/configuredAgent');
const { currentUser } = require('./lib/approval');

const HOST = '127.0.0.1';
// أسماء هذا الجهاز بس. الـ proxy مال Vite يمرر نفس الـ Host اللي فتحه المتصفح (localhost:5173 مثلًا)
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const ACTIONS = { approve: 'approved', reject: 'rejected' }; // نفس decide.js
const STATUS_BY_CODE = {
  INVALID_INPUT: 400,
  INVALID_WORKFLOW: 400,
  INVALID_AGENT: 400,
  RUN_NOT_FOUND: 404,
  WORKFLOW_NOT_FOUND: 404,
  AGENT_NOT_FOUND: 404,
  NOT_WAITING_APPROVAL: 409,
  GITHUB_FAILED: 502, // GitHub ما رد، أو رفض (حد الطلبات)
  HASH_MISMATCH: 409,
  WORKFLOW_EXISTS: 409,
  AGENT_EXISTS: 409,
};

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const invalid = (code, message) => Object.assign(new Error(message), { code });

// وين ينستخدم الـ Agent: أسماء الـ workflows (بخطوة agent، أو ضمن allowed_agents للـ Handoff)، و«الفريق» لـ Agents الفريق
const usedBy = (agentId, workflows) => [
  ...workflows
    .filter((wf) => wf.steps.some((step) => step.agent === agentId || step.allowed_agents?.includes(agentId)))
    .map((wf) => wf.name),
  ...(TEAM_AGENT_IDS.includes(agentId) ? ['الفريق'] : []),
];

// أول 80 حرف من أول مدخل (بترتيب inputs الـ workflow)، للقائمة
function inputPreview(run) {
  const input = run.input ?? {};
  const key = Object.keys(run.definition?.inputs ?? input).find((k) => input[k] !== undefined && input[k] !== null);
  return Array.from(String(key === undefined ? '' : input[key])).slice(0, 80).join('');
}

// التنفيذ كامل. وإذا كان بانتظار قرار نضيف الرد وبصمته، لأن القرار ما ينقبل بدون البصمة
function withApproval(run) {
  if (run.status !== 'waiting_approval') return run;
  const { step, inputs, hash } = pendingApproval(run);
  return { ...run, pendingApproval: { stepId: step.id, inputs, hash } };
}

// engineOptions: نفس إعدادات المحرك (agents, tools, runsDir, log). الاختبارات تمرر agents وهمية،
// و workflowsDir و agentsDir (مجلدات مؤقتة بدل workflows/ و agents/config/)، و askClaude وهمي لتجربة الـ Agent،
// و fetch وهمي بدل GitHub (ملفات الفريق)
function createApp(engineOptions = {}) {
  const log = engineOptions.log ?? console.log;
  const { workflowsDir, agentsDir } = engineOptions;
  const askClaude = engineOptions.askClaude ?? require('./lib/askClaude').askClaude;
  const app = express();
  // DNS rebinding: موقع ثاني ممكن يخلي دومينه يشير لـ 127.0.0.1، والمتصفح يرسل الطلب لهنا بـ Host مالته.
  // فنقبل بس Host من أسماء هذا الجهاز، وأي Host ثاني 403 قبل أي شي
  app.use((req, res, next) => {
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (!LOCAL_HOSTS.includes(host)) return res.status(403).json({ error: 'الطلب لازم يجي على 127.0.0.1 أو localhost' });
    next();
  });
  // 1mb: ملفات الفريق تنرسل بالطلب (أقصى شي 150 ألف حرف، و JSON يكبّرها)
  app.use(express.json({ limit: '1mb' }));

  // كل Agent: مدخلاته (والاختياري منها) ومخرجاته، والـ workflows اللي تستخدمه. لشاشة الـ Agents وشاشة البناء
  app.get('/api/agents', (req, res) => {
    const workflows = listWorkflows(workflowsDir);
    res.json(
      listAgentConfigs(agentsDir).map((c) => ({
        id: c.id,
        description: c.description,
        active: c.active !== false,
        inputs: Object.entries(c.inputs).map(([name, spec]) => ({ name, required: spec.required })),
        outputs: Object.keys(c.output),
        workflows: usedBy(c.id, workflows),
      }))
    );
  });

  // الإعدادات كاملة (لنموذج التعديل)
  app.get('/api/agents/:id', (req, res) => {
    res.json(loadAgentConfig(req.params.id, agentsDir));
  });

  // Agent جديد: 201، أو 400 (إعدادات غلط)، أو 409 إذا الـ id موجود
  app.post('/api/agents', (req, res) => {
    saveAgentConfig(req.body, { create: true }, agentsDir);
    res.status(201).json({ id: req.body.id });
  });

  // تعديل: 404 إذا مو موجود. الـ id ما يتغير. ما فيه حذف: بدله active: false
  app.put('/api/agents/:id', (req, res) => {
    loadAgentConfig(req.params.id, agentsDir);
    if (req.body?.id !== req.params.id) throw invalid('INVALID_AGENT', `الـ id ما يتغير بالتعديل: لازم يبقى "${req.params.id}"`);
    saveAgentConfig(req.body, { create: false }, agentsDir);
    res.json({ id: req.params.id });
  });

  // يشغّل الـ Agent لوحده ويرجع المخرج مباشرة: بدون تنفيذ، فما ينحفظ شي بـ runs/.
  // المدخل الفاضي يصير null إذا اختياري، والمطلوب لازم يجي
  app.post('/api/agents/:id/test', async (req, res) => {
    const config = loadAgentConfig(req.params.id, agentsDir);
    const given = req.body?.inputs;
    if (!isPlainObject(given)) throw invalid('INVALID_INPUT', 'المطلوب: inputs (كائن)، مثل {"text": "..."}');
    const inputs = {};
    for (const [name, spec] of Object.entries(config.inputs)) {
      const value = given[name];
      const empty = value === undefined || value === null || (typeof value === 'string' && !value.trim());
      if (empty && spec.required) throw invalid('INVALID_INPUT', `المدخل مطلوب: ${name}`);
      inputs[name] = empty ? null : value;
    }
    res.json({ output: await runConfiguredAgent(config, inputs, { askClaude }) });
  });

  app.get('/api/workflows', (req, res) => {
    res.json(listWorkflows(workflowsDir).map(({ id, name, description, inputs }) => ({ id, name, description, inputs })));
  });

  // workflow جديد من شاشة البناء: 201، أو 400 مع قائمة الأخطاء، أو 409 إذا الـ id موجود
  app.post('/api/workflows', (req, res) => {
    const def = req.body;
    saveWorkflow(def, loadRegistries(def, engineOptions), workflowsDir);
    res.status(201).json({ id: def.id });
  });

  // التعريف كامل (مع الخطوات)
  app.get('/api/workflows/:id', (req, res) => {
    res.json(loadWorkflow(req.params.id, workflowsDir));
  });

  // تعديل: نفس فحص الإنشاء. 404 إذا مو موجود، والـ id ما يتغير
  app.put('/api/workflows/:id', (req, res) => {
    const def = req.body;
    loadWorkflow(req.params.id, workflowsDir);
    if (def?.id !== req.params.id) {
      throw invalid('INVALID_WORKFLOW', `الـ id ما يتغير بالتعديل: لازم يبقى "${req.params.id}"`);
    }
    saveWorkflow(def, loadRegistries(def, engineOptions), workflowsDir, { create: false });
    res.json({ id: def.id });
  });

  // حذف الملف. التنفيذات القديمة تبقى، لأن كل تنفيذ محفوظ وياه نسخة من الـ workflow
  app.delete('/api/workflows/:id', (req, res) => {
    deleteWorkflow(req.params.id, workflowsDir);
    res.json({ id: req.params.id });
  });

  app.post('/api/workflows/:id/runs', async (req, res) => {
    const def = loadWorkflow(req.params.id, workflowsDir);

    // بدون approve: يتوقف عند الموافقة بحالة waiting_approval (مثل --no-wait).
    // ننتظر بس لحد ما ينحفظ السجل (onStart)، مو لحد ما تخلص الوكلاء.
    // المحرك يتحقق من المدخلات قبل onStart: الدخل الغلط يرجع 400 (INVALID_INPUT)
    let started = false;
    const run = await new Promise((resolve, reject) => {
      const onStart = (r) => { started = true; resolve(r); };
      runWorkflow(def, req.body?.inputs, { ...engineOptions, onStart }).catch((err) => {
        if (!started) return reject(err);
        log(`فشل التنفيذ: ${err.message}`); // الفشل بعد البداية محفوظ بالسجل بحالة failed
      });
    });
    res.status(202).json({ runId: run.id });
  });

  // الفريق: { goal, size, files?, github? }. نفس التشغيل: 202 أول ما ينحفظ السجل، والدخل الغلط 400 قبل أي Agent
  app.post('/api/team', async (req, res) => {
    let started = false;
    const run = await new Promise((resolve, reject) => {
      const onStart = (r) => { started = true; resolve(r); };
      runTeam({ goal: req.body?.goal, size: req.body?.size, files: req.body?.files, github: req.body?.github }, { ...engineOptions, onStart }).catch((err) => {
        if (!started) return reject(err);
        log(`فشل الفريق: ${err.message}`); // الفشل بعد البداية محفوظ بالسجل بحالة failed
      });
    });
    res.status(202).json({ runId: run.id });
  });

  app.get('/api/runs', (req, res) => {
    const { runs } = listRuns(engineOptions.runsDir);
    res.json(
      runs
        .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))) // الأحدث أولًا
        .map((run) => ({
          id: run.id,
          status: run.status,
          startedAt: run.startedAt,
          workflow: run.workflow, // اسم الـ workflow
          preview: inputPreview(run),
        }))
    );
  });

  app.get('/api/runs/:id', (req, res) => {
    res.json(withApproval(loadRun(req.params.id, engineOptions.runsDir)));
  });

  app.post('/api/runs/:id/decision', async (req, res) => {
    const { decision, comment = '', hash } = req.body ?? {};
    if (!Object.hasOwn(ACTIONS, decision) || !isNonEmptyString(hash) || typeof comment !== 'string') {
      return res.status(400).json({ error: 'المطلوب: decision (approve أو reject) و hash، و comment نص اختياري' });
    }
    // نفس decide.js: decidedBy = مستخدم نظام التشغيل اللي شغّل السيرفر (ما في تسجيل دخول)
    const run = await resumeRun(
      req.params.id,
      { decision: ACTIONS[decision], hash, comment, decidedBy: currentUser() },
      engineOptions
    );
    res.json(withApproval(run));
  });

  // كل الأخطاء JSON. err.status يجي من express.json (مثل 400 لـ JSON مكسور).
  // errors: قائمة أخطاء تعريف الـ workflow (INVALID_WORKFLOW)
  app.use((err, req, res, next) => {
    res.status(STATUS_BY_CODE[err.code] ?? err.status ?? 500).json({ error: err.message, errors: err.errors });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, HOST, (err) => {
    if (err) throw err;
    console.log(`السيرفر يسمع على http://${HOST}:${port}`);
  });
}

module.exports = { createApp };
