const fs = require('fs');
const { createRun, runStep, saveRun } = require('./runLogger');

const STEP_TYPES = ['agent', 'human_approval', 'tool'];
const DECISIONS = ['approved', 'rejected'];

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
    const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
    if (inputs !== undefined && !isPlainObject(inputs)) {
      throw new Error(`الخطوة "${step.id}": inputs لازم يكون كائن`);
    }

    if (type === 'agent' && !Object.hasOwn(agents, step.agent)) {
      throw new Error(`الخطوة "${step.id}": الوكيل غير موجود في السجل: ${step.agent}`);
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
}

// workflowSource: مسار ملف JSON، أو كائن التعريف نفسه (مفيد للاختبارات)
//
// options (كلها اختيارية، وتُمرَّر من الخارج — dependency injection):
//   approve: دالة الموافقة البشرية. تستلم inputs الخطوة (كائن) وترجع { decision: 'approved' | 'rejected', comment, decidedBy? }
//   agents:  سجل الوكلاء (الافتراضي agents/registry.js). الاختبارات تمرر وكلاء وهميين
//   tools:   سجل الأدوات (الافتراضي tools/registry.js). كل أداة { prepare?, run } (التفاصيل بـ tools/registry.js)
//   runsDir: مجلد حفظ السجلات (الافتراضي runs/)
//   log:     دالة الطباعة (الافتراضي console.log)
async function runWorkflow(workflowSource, initialInput, options = {}) {
  const { approve, runsDir, log = console.log } = options;

  const workflowDef =
    typeof workflowSource === 'string'
      ? JSON.parse(fs.readFileSync(workflowSource, 'utf8'))
      : workflowSource;

  // نحمّل السجلات الحقيقية فقط إذا ما انمرر بديل (agents → Claude، tools → بيانات الطلبات)
  const agents = options.agents ?? require('../agents/registry').agents;
  const usesTools = Array.isArray(workflowDef?.steps) && workflowDef.steps.some((s) => s?.type === 'tool');
  const tools = options.tools ?? (usesTools ? require('../tools/registry').tools : {});

  validateWorkflow(workflowDef, agents, tools);

  const needsApproval = workflowDef.steps.some((s) => s.type === 'human_approval');
  if (needsApproval && typeof approve !== 'function') {
    throw new Error('الـ workflow فيه خطوة human_approval لكن ما تم تمرير دالة approve في options');
  }

  const run = createRun(workflowDef.name, initialInput);

  const stepsById = Object.fromEntries(workflowDef.steps.map(s => [s.id, s]));
  const maxSteps = workflowDef.max_steps || 10;

  const context = { input: initialInput, steps: {} };
  let currentStepId = workflowDef.steps[0]?.id || null;
  let stepCount = 0;
  const visits = {}; // عدد مرات دخول كل خطوة (لـ max_visits)
  let rejected = false;

  try {
    while (currentStepId) {
      stepCount++;
      if (stepCount > maxSteps) {
        throw new Error(`تجاوز الحد الأقصى للخطوات (${maxSteps})`);
      }

      const step = stepsById[currentStepId];
      if (!step) throw new Error(`الخطوة غير موجودة: ${currentStepId}`);

      // الفحص قبل تشغيل الخطوة (مو بعدها): حتى ما يُصرف طلب على Claude لرد ما راح يتراجع
      visits[step.id] = (visits[step.id] ?? 0) + 1;
      if (step.max_visits !== undefined && visits[step.id] > step.max_visits) {
        throw new Error(`الخطوة "${step.id}" تجاوزت max_visits (${step.max_visits})`);
      }

      let output;
      const type = step.type ?? 'agent';
      // نفس الشي لكل الأنواع: inputs الخطوة بعد تعويض المتغيرات
      const stepInputs = resolveInputs(step.inputs, context);

      if (type === 'human_approval') {
        log(`طلب موافقة بشرية (${stepCount}): ${step.id}...`);

        output = await runStep(run, step.id, stepInputs, async () => {
          // نحفظ السجل قبل ما نسأل: إذا انقطع التنفيذ يبقى waiting_approval
          run.status = 'waiting_approval';
          saveRun(run, runsDir);

          const result = await approve(stepInputs);

          run.status = 'running';
          if (!result || !DECISIONS.includes(result.decision)) {
            throw new Error(`قرار غير صالح من دالة الموافقة: ${JSON.stringify(result)}`);
          }
          return {
            decision: result.decision,
            comment: result.comment ?? '',
            decidedBy: result.decidedBy ?? null, // مين قرر (حسب دالة الموافقة؛ بالترمينال = مستخدم النظام)
            decidedAt: new Date().toISOString(),
          };
        });
      } else if (type === 'tool') {
        const tool = tools[step.tool];
        log(`تشغيل الأداة (${stepCount}): ${step.id}...`);

        output = await runStep(run, step.id, stepInputs, async () => {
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
        const agentFn = agents[step.agent];
        if (!agentFn) throw new Error(`الوكيل غير موجود في السجل: ${step.agent}`);

        log(`تشغيل الخطوة (${stepCount}): ${step.id}...`);

        output = await runStep(run, step.id, stepInputs, () => agentFn(stepInputs));
      }

      context.steps[step.id] = output;
      log(output);

      // الرفض البشري قرار طبيعي (مو خطأ): ينهي التنفيذ بحالة rejected
      if (step.type === 'human_approval' && output.decision === 'rejected') {
        rejected = true;
        break;
      }

      currentStepId = getNextStepId(step.next, context);
    }

    if (rejected) {
      run.status = 'rejected';
      run.output = null;
    } else {
      run.status = 'completed';
      run.output = workflowDef.output ? resolveValue(workflowDef.output, context) : null;
    }
  } catch (err) {
    run.status = 'failed';
    run.error = err.message;
    throw err;
  } finally {
    run.finishedAt = new Date().toISOString();
    const file = saveRun(run, runsDir);
    log(`\nسجل التنفيذ محفوظ في: ${file}`);
  }

  return run;
}

module.exports = { runWorkflow, resolveValue, validateWorkflow };
