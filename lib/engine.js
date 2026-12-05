const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  createRun, startStep, finishStep, failStep, runStep, saveRun, loadRun,
} = require('./runLogger');

const STEP_TYPES = ['agent', 'human_approval', 'tool'];
const DECISIONS = ['approved', 'rejected'];
const INPUT_TYPES = ['text', 'textarea', 'select'];

const isVariable = (value) => typeof value === 'string' && /^\{\{.+\}\}$/.test(value);
const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function getByPath(pathStr, context) {
  return pathStr.trim().split('.').reduce((obj, key) => obj?.[key], context);
}

function resolveValue(value, context) {
  if (typeof value !== 'string') return value;

  const match = value.match(/^\{\{(.+)\}\}$/);
  if (!match) return value;

  let pathStr = match[1].trim();
  const isOptional = pathStr.endsWith('?');
  if (isOptional) pathStr = pathStr.slice(0, -1);

  const resolved = getByPath(pathStr, context);
  if (resolved === undefined) {
    if (isOptional) return null;
    throw new Error(`المتغير غير موجود: ${value}`);
  }
  return resolved;
}

function resolveInputs(inputsConfig, context) {
  const resolved = {};
  for (const [key, val] of Object.entries(inputsConfig || {})) {
    resolved[key] = resolveValue(val, context);
  }
  return resolved;
}

// يحدد الخطوة التالية بناءً على نص مباشر أو شرط if/then/else
function getNextStepId(nextConfig, context) {
  if (!nextConfig) return null;
  if (typeof nextConfig === 'string') return nextConfig;

  const actualValue = getByPath(nextConfig.if.field, context);
  return actualValue === nextConfig.if.equals ? nextConfig.then : nextConfig.else;
}

// يتأكد من صحة تعريف الـ workflow قبل التشغيل حتى لا تُصرف أي طلبات على Claude بدون داعي
function validateNext(step, ids) {
  const next = step.next;
  if (next === undefined || next === null) return;

  const where = `الخطوة "${step.id}"`;
  const checkTarget = (target, label) => {
    if (target !== null && !ids.has(target)) {
      throw new Error(`${where}: ${label} يشير لخطوة غير موجودة: ${JSON.stringify(target)}`);
    }
  };

  if (typeof next === 'string') return checkTarget(next, 'next');

  if (typeof next !== 'object' || Array.isArray(next)) {
    throw new Error(`${where}: next لازم يكون نص أو كائن فيه if/then/else`);
  }
  if (!next.if || typeof next.if.field !== 'string' || !('equals' in next.if)) {
    throw new Error(`${where}: next.if لازم يحتوي field (نص) و equals`);
  }
  if (!('then' in next) || !('else' in next)) {
    throw new Error(`${where}: next لازم يحتوي then و else`);
  }
  checkTarget(next.then, 'then');
  checkTarget(next.else, 'else');
}

// inputs الـ workflow: تعريف حقول التشغيل، مثل { complaint: { label, type: 'textarea', required: true } }
function validateInputSpecs(inputs) {
  if (!isPlainObject(inputs)) throw new Error('inputs الـ workflow لازم يكون كائن');
  for (const [key, spec] of Object.entries(inputs)) {
    const where = `المدخل "${key}"`;
    if (!/^\w+$/.test(key)) throw new Error(`${where}: الاسم لازم يكون حروف إنجليزية وأرقام و _ فقط`);
    if (!isPlainObject(spec)) throw new Error(`${where}: لازم يكون كائن`);
    if (typeof spec.label !== 'string' || !spec.label.trim()) throw new Error(`${where}: label مطلوب (نص)`);
    if (!INPUT_TYPES.includes(spec.type)) {
      throw new Error(`${where}: type غير معروف: ${JSON.stringify(spec.type)} (المسموح: ${INPUT_TYPES.join(', ')})`);
    }
    if (spec.required !== undefined && typeof spec.required !== 'boolean') {
      throw new Error(`${where}: required لازم يكون true أو false`);
    }
    const validOptions = Array.isArray(spec.options) && spec.options.length > 0 && spec.options.every((o) => typeof o === 'string');
    if (spec.type === 'select' && !validOptions) {
      throw new Error(`${where}: select لازم يكون بيه options (قائمة نصوص مو فاضية)`);
    }
  }
}

// كل {{input.x}} بالخطوات لازم يكون معرّف بـ inputs، والمدخل الاختياري لازم ينكتب {{input.x?}}
// (وإلا التشغيل بدونه يفشل بنص الطريق، بعد ما انصرفت طلبات على Claude)
function validateInputRefs(def) {
  for (const step of def.steps) {
    for (const value of Object.values(step.inputs ?? {})) {
      const ref = typeof value === 'string' && value.match(/^\{\{\s*input\.(\w+)[^?}]*(\?)?\s*\}\}$/);
      if (!ref) continue;
      const [, key, optional] = ref;
      if (!Object.hasOwn(def.inputs, key)) {
        throw new Error(`الخطوة "${step.id}": ${value} يستخدم مدخل مو معرّف بـ inputs: ${key}`);
      }
      if (!def.inputs[key].required && !optional) {
        throw new Error(`الخطوة "${step.id}": المدخل ${key} اختياري، فلازم ينكتب {{input.${key}?}}`);
      }
    }
  }
}

// مدخلات التشغيل حسب inputs الـ workflow. الخطأ بيه code: 'INVALID_INPUT' (السيرفر يرجع بيه 400)
function validateRunInputs(specs, values) {
  const fail = (message) => { throw Object.assign(new Error(message), { code: 'INVALID_INPUT' }); };
  if (!isPlainObject(values)) fail('المدخلات لازم تكون كائن، مثل {"complaint": "..."}');

  for (const key of Object.keys(values)) {
    if (!Object.hasOwn(specs, key)) fail(`حقل غير معرّف: ${key} (المعرّف: ${Object.keys(specs).join('، ')})`);
  }
  for (const [key, spec] of Object.entries(specs)) {
    const value = values[key];
    const name = `${spec.label} (${key})`;
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
      if (spec.required) fail(`الحقل مطلوب: ${name}`);
      continue;
    }
    if (typeof value !== 'string') fail(`الحقل ${name} لازم يكون نص`);
    if (spec.type === 'select' && !spec.options.includes(value)) {
      fail(`قيمة غير مسموحة للحقل ${name}: ${JSON.stringify(value)} (المسموح: ${spec.options.join('، ')})`);
    }
  }
}

function validateWorkflow(def, agents, tools = {}) {
  if (!def || typeof def !== 'object') {
    throw new Error('تعريف الـ workflow غير صالح');
  }
  if (!Array.isArray(def.steps) || def.steps.length === 0) {
    throw new Error('steps مطلوبة ولا يجوز أن تكون فاضية');
  }
  if (def.max_steps !== undefined && (!Number.isInteger(def.max_steps) || def.max_steps < 1)) {
    throw new Error('max_steps لازم يكون رقم صحيح أكبر من صفر');
  }

  const ids = new Set();
  def.steps.forEach((step, i) => {
    if (!step || typeof step.id !== 'string' || !step.id) {
      throw new Error(`الخطوة رقم ${i + 1}: id مطلوب (نص)`);
    }
    if (ids.has(step.id)) throw new Error(`id مكرر: ${step.id}`);
    ids.add(step.id);

    if (step.max_visits !== undefined && (!Number.isInteger(step.max_visits) || step.max_visits < 1)) {
      throw new Error(`الخطوة "${step.id}": max_visits لازم يكون رقم صحيح أكبر من صفر`);
    }

    const type = step.type ?? 'agent'; // الافتراضي agent حتى تبقى الخطوات القديمة تشتغل
    if (!STEP_TYPES.includes(type)) {
      throw new Error(
        `الخطوة "${step.id}": type غير معروف: ${JSON.stringify(step.type)} (المسموح: ${STEP_TYPES.join(', ')})`
      );
    }

    // كل أنواع الخطوات تستخدم inputs (كائن). الاسم القديم input نرفضه برسالة واضحة بدل ما يتجاهل بصمت
    if (Object.hasOwn(step, 'input')) {
      throw new Error(`الخطوة "${step.id}": الحقل input تغيّر اسمه إلى inputs (كائن)`);
    }
    const { inputs } = step;
    if (inputs !== undefined && !isPlainObject(inputs)) {
      throw new Error(`الخطوة "${step.id}": inputs لازم يكون كائن`);
    }

    if (type === 'agent') {
      // agent متغير (مثل {{steps.router.agent}}): نفحص allowed_agents و default_agent بدله
      if (isVariable(step.agent)) {
        if (!Array.isArray(step.allowed_agents) || step.allowed_agents.length === 0) {
          throw new Error(`الخطوة "${step.id}": agent متغير، فلازم allowed_agents (قائمة مو فاضية)`);
        }
        for (const name of step.allowed_agents) {
          if (!Object.hasOwn(agents, name)) {
            throw new Error(`الخطوة "${step.id}": الوكيل غير موجود في السجل (allowed_agents): ${name}`);
          }
        }
        if (!step.allowed_agents.includes(step.default_agent)) {
          throw new Error(`الخطوة "${step.id}": default_agent لازم يكون من allowed_agents: ${step.default_agent}`);
        }
      } else if (!Object.hasOwn(agents, step.agent)) {
        throw new Error(`الخطوة "${step.id}": الوكيل غير موجود في السجل: ${step.agent}`);
      }
    }
    if (type === 'human_approval' && (inputs === undefined || Object.keys(inputs).length === 0)) {
      throw new Error(`الخطوة "${step.id}": خطوة human_approval لازم يكون بيها inputs (كائن مو فاضي)`);
    }
    if (type === 'tool') {
      if (!Object.hasOwn(tools, step.tool) || typeof tools[step.tool]?.run !== 'function') {
        throw new Error(`الخطوة "${step.id}": الأداة غير موجودة في السجل: ${step.tool}`);
      }
      const { prepare } = tools[step.tool];
      if (prepare !== undefined && typeof prepare !== 'function') {
        throw new Error(`الخطوة "${step.id}": prepare للأداة ${step.tool} لازم يكون دالة`);
      }
    }
  });

  def.steps.forEach((step) => validateNext(step, ids));

  // inputs اختياري هنا (تعريفات الاختبارات الصغيرة بدونه)، بس كل ملف بـ workflows/ لازم يكون بيه (lib/workflows.js)
  if (def.inputs !== undefined) {
    validateInputSpecs(def.inputs);
    validateInputRefs(def);
  }
}

// نحمّل السجلات الحقيقية فقط إذا ما انمرر بديل (agents → Claude، tools → بيانات الطلبات).
// الوكلاء ينقرون من agents/config/ كل مرة، فالـ Agent الجديد يشتغل بدون إعادة تشغيل
function loadRegistries(def, options) {
  const agents = options.agents ?? require('../agents/registry').loadAgents();
  const usesTools = Array.isArray(def?.steps) && def.steps.some((s) => s?.type === 'tool');
  const tools = options.tools ?? (usesTools ? require('../tools/registry').tools : {});
  return { agents, tools };
}

// يتحقق من قرار الموافقة ويحوّله للشكل اللي ينحفظ بالسجل
function toDecisionOutput(result) {
  if (!result || !DECISIONS.includes(result.decision)) {
    throw new Error(`قرار غير صالح من دالة الموافقة: ${JSON.stringify(result)}`);
  }
  return {
    decision: result.decision,
    comment: result.comment ?? '',
    decidedBy: result.decidedBy ?? null, // مين قرر (حسب دالة الموافقة؛ بالترمينال = مستخدم النظام)
    decidedAt: new Date().toISOString(),
  };
}

// JSON بترتيب مفاتيح ثابت: نفس القيمة تعطي نفس النص، فنفس البصمة، مهما كان ترتيب المفاتيح بالملف
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// بصمة قصيرة: أول 8 حروف (hex) من SHA-256
function fingerprint(value) {
  return crypto.createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 8);
}

// الموافقة اللي ينتظرها تنفيذ متوقف: الخطوة، ومدخلاتها (مثل { reply })، وبصمتها.
// المدخلات تنحسب من state، لأن منه يكمل التنفيذ ويطلع المخرج النهائي، مو من نسخة المدخل
// المحفوظة بسجل الخطوة. فاللي يعرضه pending.js وتغطيه البصمة هو نفسه اللي راح يُستخدم بعد القرار.
function pendingApproval(run) {
  const step = run.definition?.steps?.find((s) => s.id === run.state?.currentStepId);
  if (!step || (step.type ?? 'agent') !== 'human_approval') {
    throw new Error(`حالة التنفيذ ${run.id} غير متسقة: الخطوة الحالية مو موافقة بانتظار قرار`);
  }
  const inputs = resolveInputs(step.inputs, { input: run.input, steps: run.state.stepOutputs });
  return { step, inputs, hash: fingerprint(inputs) };
}

// workflowSource: مسار ملف JSON، أو كائن التعريف نفسه (مفيد للاختبارات)
//
// options (كلها اختيارية، وتُمرَّر من الخارج — dependency injection):
//   approve: دالة الموافقة البشرية. تستلم inputs الخطوة (كائن) وترجع { decision: 'approved' | 'rejected', comment, decidedBy? }
//            إذا ما انمررت: خطوة human_approval تحفظ التنفيذ بحالة waiting_approval وتوقف، ويكمل لاحقًا بـ resumeRun
//   agents:  سجل الوكلاء (الافتراضي agents/registry.js). الاختبارات تمرر وكلاء وهميين
//   tools:   سجل الأدوات (الافتراضي tools/registry.js). كل أداة { prepare?, run } (التفاصيل بـ tools/registry.js)
//   runsDir: مجلد حفظ السجلات (الافتراضي runs/)
//   log:     دالة الطباعة (الافتراضي console.log)
//   onStart: تُستدعى بالسجل بعد ما ينحفظ بحالة running وقبل أول خطوة (السيرفر يرجع منها runId بدون انتظار)
async function runWorkflow(workflowSource, initialInput, options = {}) {
  const workflowDef =
    typeof workflowSource === 'string'
      ? JSON.parse(fs.readFileSync(workflowSource, 'utf8'))
      : workflowSource;

  const { agents, tools } = loadRegistries(workflowDef, options);
  validateWorkflow(workflowDef, agents, tools);
  // قبل ما ينحفظ أي سجل أو ينصرف أي طلب على Claude
  if (workflowDef.inputs !== undefined) validateRunInputs(workflowDef.inputs, initialInput);

  const run = createRun(workflowDef.name, initialInput, {
    workflowFile: typeof workflowSource === 'string' ? path.resolve(workflowSource) : null, // للعرض فقط
    // نسخة من التعريف وقت التشغيل: الاستئناف يستخدمها، مو workflow.json الحالي
    definition: structuredClone(workflowDef),
    // كل اللي يحتاجه الاستئناف محفوظ بالسجل، فما يعتمد على أي شي بالذاكرة
    state: {
      currentStepId: workflowDef.steps[0]?.id ?? null,
      stepOutputs: {},
      visits: {},
      stepCount: 0,
    },
  });
  // نحفظ من البداية: التنفيذ يظهر بحالة running قبل ما تخلص أول خطوة
  saveRun(run, options.runsDir);
  options.onStart?.(run);

  return execute(run, { ...options, agents, tools });
}

// يكمل تنفيذ متوقف عند human_approval بقرار بشري.
// decision: { decision: 'approved' | 'rejected', hash, comment?, decidedBy? }
//   hash: بصمة الرد اللي شافه الموافق (يطبعها pending.js). لازم تطابق الرد الحالي بالسجل
// options: نفس runWorkflow (agents, tools, approve, runsDir, log)
async function resumeRun(runId, decision, options = {}) {
  const { runsDir, log = console.log } = options;

  // نتحقق من القرار قبل ما نلمس السجل: القرار الغلط ما يستهلك الموافقة المعلّقة
  const decisionOutput = toDecisionOutput(decision);
  if (typeof decision.hash !== 'string' || decision.hash === '') {
    throw new Error('بصمة الرد مطلوبة مع القرار (تنطبع مع الرد بـ node pending.js)');
  }

  const run = loadRun(runId, runsDir); // يرمي إذا الرقم غير صالح أو التنفيذ غير موجود
  // القرار مرة وحدة فقط
  if (run.status !== 'waiting_approval') {
    throw Object.assign(
      new Error(`التنفيذ ${runId} مو بانتظار موافقة (الحالة الحالية: ${run.status})`),
      { code: 'NOT_WAITING_APPROVAL' }
    );
  }
  if (!run.definition || !run.state) {
    throw new Error(`التنفيذ ${runId} ما بيه حالة محفوظة للاستئناف (سجل قديم)`);
  }

  // النسخة المحفوظة بالسجل، مو workflow.json الحالي
  const def = run.definition;
  const { agents, tools } = loadRegistries(def, options);
  // الوكلاء أو الأدوات ممكن تغيّرت من وقت الإيقاف: نتأكد قبل ما نستهلك القرار
  validateWorkflow(def, agents, tools);

  const { state } = run;
  const { step, hash: currentHash } = pendingApproval(run);
  const entry = [...run.steps].reverse().find((s) => s.name === state.currentStepId && s.status === 'running');
  if (!entry) {
    throw new Error(`حالة التنفيذ ${runId} غير متسقة: الخطوة الحالية مو موافقة بانتظار قرار`);
  }

  // القرار يخص الرد اللي انعرض. إذا الرد تغيّر من وقت العرض، أو البصمة منسوخة من تنفيذ ثاني،
  // نرفض قبل ما يُستهلك القرار: التنفيذ يبقى بانتظار موافقة
  if (decision.hash !== currentHash) {
    throw Object.assign(
      new Error(
        `البصمة ما تطابق الرد الحالي للتنفيذ ${runId}: الرد تغيّر من وقت ما انعرض، أو البصمة لتنفيذ ثاني. اعرضه من جديد بـ node pending.js`
      ),
      { code: 'HASH_MISMATCH' }
    );
  }
  decisionOutput.replyHash = currentHash;

  // من هنا القرار انستهلك: نسجّله ونحفظ فورًا قبل ما نكمل،
  // حتى أي قرار ثاني يجي بعده يشوف الحالة مو waiting_approval
  finishStep(entry, decisionOutput);
  state.stepOutputs[step.id] = decisionOutput;
  log(decisionOutput);

  if (decisionOutput.decision === 'rejected') {
    run.status = 'rejected';
    run.output = null;
    state.currentStepId = null;
    run.finishedAt = new Date().toISOString();
    const file = saveRun(run, runsDir);
    log(`\nسجل التنفيذ محفوظ في: ${file}`);
    return run;
  }

  run.status = 'running';
  state.currentStepId = getNextStepId(step.next, { input: run.input, steps: state.stepOutputs });
  saveRun(run, runsDir);

  return execute(run, { ...options, agents, tools });
}

// يشغّل التنفيذ من run.state.currentStepId. نفس الدالة للتشغيل الجديد وللاستئناف،
// فما في منطق مختلف بين الاثنين.
async function execute(run, { agents, tools, approve, runsDir, log = console.log }) {
  const def = run.definition;
  const { state } = run;
  const stepsById = Object.fromEntries(def.steps.map((s) => [s.id, s]));
  const maxSteps = def.max_steps || 10;
  // context.steps هو نفس كائن state.stepOutputs: كل مخرج جديد يصير جزء من الحالة المحفوظة
  const context = { input: run.input, steps: state.stepOutputs };
  let rejected = false;
  let paused = false;

  try {
    while (state.currentStepId) {
      state.stepCount++;
      if (state.stepCount > maxSteps) {
        throw new Error(`تجاوز الحد الأقصى للخطوات (${maxSteps})`);
      }

      const step = stepsById[state.currentStepId];
      if (!step) throw new Error(`الخطوة غير موجودة: ${state.currentStepId}`);

      // الفحص قبل تشغيل الخطوة (مو بعدها): حتى ما يُصرف طلب على Claude لرد ما راح يتراجع
      state.visits[step.id] = (state.visits[step.id] ?? 0) + 1;
      if (step.max_visits !== undefined && state.visits[step.id] > step.max_visits) {
        throw new Error(`الخطوة "${step.id}" تجاوزت max_visits (${step.max_visits})`);
      }

      let output;
      const type = step.type ?? 'agent';
      // نفس الشي لكل الأنواع: inputs الخطوة بعد تعويض المتغيرات
      const stepInputs = resolveInputs(step.inputs, context);

      if (type === 'human_approval') {
        log(`طلب موافقة بشرية (${state.stepCount}): ${step.id}...`);
        const entry = startStep(run, step.id, stepInputs);

        // نحفظ السجل (مع الحالة كاملة) قبل ما نسأل أو نوقف:
        // إذا انقطع التنفيذ يبقى waiting_approval، وقابل للاستئناف بـ resumeRun
        run.status = 'waiting_approval';
        saveRun(run, runsDir);

        if (typeof approve !== 'function') {
          paused = true;
          log(`\nالتنفيذ متوقف بانتظار موافقة: ${run.id}`);
          return run;
        }

        try {
          output = finishStep(entry, toDecisionOutput(await approve(stepInputs)));
        } catch (err) {
          failStep(entry, err);
          throw err;
        }
        run.status = 'running';
      } else if (type === 'tool') {
        const tool = tools[step.tool];
        log(`تشغيل الأداة (${state.stepCount}): ${step.id}...`);

        output = await runStep(run, step.id, stepInputs, async () => {
          saveRun(run, runsDir); // الخطوة انضافت بحالة running: نحفظ حتى يشوفها السيرفر وهي شغالة
          // prepare قبل run: المدخل المرفوض ما يوصل للأداة أبدًا.
          // الرفض المتوقع ({ skip, output }) ما يفشّل التنفيذ؛ الخطأ المرمي (من prepare أو run) يفشّله
          const prepared = tool.prepare ? await tool.prepare(stepInputs) : { inputs: stepInputs };
          if (prepared?.skip === true) return prepared.output;
          if (!prepared || !('inputs' in prepared)) {
            throw new Error(`prepare للأداة ${step.tool} رجّع نتيجة غير صالحة`);
          }
          return tool.run(prepared.inputs);
        });
      } else {
        let agentName = step.agent;
        let extra = {};
        if (isVariable(step.agent)) {
          // الاسم جاي من AI (مثل الـ router): اسم مو ضمن allowed_agents حالة متوقعة، فنستخدم default_agent
          const requested = resolveValue(step.agent, context);
          agentName = step.allowed_agents.includes(requested) ? requested : step.default_agent;
          if (agentName !== requested) {
            extra = { fallback: { requested, used: agentName } };
            log(`الوكيل ${JSON.stringify(requested)} مو ضمن allowed_agents، نستخدم ${agentName}`);
          }
        }
        const agentFn = agents[agentName];
        if (!agentFn) throw new Error(`الوكيل غير موجود في السجل: ${agentName}`);

        log(`تشغيل الخطوة (${state.stepCount}): ${step.id}...`);

        output = await runStep(run, step.id, stepInputs, () => {
          saveRun(run, runsDir); // الخطوة انضافت بحالة running: نحفظ حتى يشوفها السيرفر وهي شغالة
          return agentFn(stepInputs);
        }, extra);
      }

      context.steps[step.id] = output;
      log(output);

      // الرفض البشري قرار طبيعي (مو خطأ): ينهي التنفيذ بحالة rejected
      if (type === 'human_approval' && output.decision === 'rejected') {
        rejected = true;
        break;
      }

      state.currentStepId = getNextStepId(step.next, context);
    }

    if (rejected) {
      run.status = 'rejected';
      run.output = null;
      state.currentStepId = null;
    } else {
      run.status = 'completed';
      run.output = def.output ? resolveValue(def.output, context) : null;
    }
  } catch (err) {
    run.status = 'failed';
    run.error = err.message;
    throw err;
  } finally {
    // الإيقاف مو نهاية: السجل انحفظ بحالة waiting_approval، فما نكتب finishedAt ولا نغيّر الحالة
    if (!paused) {
      run.finishedAt = new Date().toISOString();
      const file = saveRun(run, runsDir);
      log(`\nسجل التنفيذ محفوظ في: ${file}`);
    }
  }

  return run;
}

module.exports = { runWorkflow, resumeRun, pendingApproval, resolveValue, validateWorkflow, loadRegistries };
