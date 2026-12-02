const fs = require('fs');
const { agents } = require('../agents/registry');
const { createRun, runStep, saveRun } = require('./runLogger');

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

function validateWorkflow(def) {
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

    if (!Object.hasOwn(agents, step.agent)) {
      throw new Error(`الخطوة "${step.id}": الوكيل غير موجود في السجل: ${step.agent}`);
    }
  });

  def.steps.forEach((step) => validateNext(step, ids));
}

async function runWorkflow(workflowPath, initialInput) {
  const workflowDef = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
  validateWorkflow(workflowDef);
  const run = createRun(workflowDef.name, initialInput);

  const stepsById = Object.fromEntries(workflowDef.steps.map(s => [s.id, s]));
  const maxSteps = workflowDef.max_steps || 10;

  const context = { input: initialInput, steps: {} };
  let currentStepId = workflowDef.steps[0]?.id || null;
  let stepCount = 0;

  try {
    while (currentStepId) {
      stepCount++;
      if (stepCount > maxSteps) {
        throw new Error(`تجاوز الحد الأقصى للخطوات (${maxSteps})`);
      }

      const step = stepsById[currentStepId];
      if (!step) throw new Error(`الخطوة غير موجودة: ${currentStepId}`);

      const agentFn = agents[step.agent];
      if (!agentFn) throw new Error(`الوكيل غير موجود في السجل: ${step.agent}`);

      const stepInputs = resolveInputs(step.inputs, context);
      console.log(`تشغيل الخطوة (${stepCount}): ${step.id}...`);

      const output = await runStep(run, step.id, stepInputs, () => agentFn(stepInputs));
      context.steps[step.id] = output;
      console.log(output);

      currentStepId = getNextStepId(step.next, context);
    }

    run.status = 'completed';
    run.output = workflowDef.output ? resolveValue(workflowDef.output, context) : null;
  } catch (err) {
    run.status = 'failed';
    run.error = err.message;
    throw err;
  } finally {
    run.finishedAt = new Date().toISOString();
    const file = saveRun(run);
    console.log(`\nسجل التنفيذ محفوظ في: ${file}`);
  }

  return run;
}

module.exports = { runWorkflow };
