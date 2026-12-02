const fs = require('fs');
const { agents } = require('../agents/registry');
const { createRun, runStep, saveRun } = require('./runLogger');

// دالة صغيرة تحوّل "{{steps.classifier}}" إلى القيمة الحقيقية من الذاكرة
function resolveValue(value, context) {
  if (typeof value !== 'string') return value;

  const match = value.match(/^\{\{(.+)\}\}$/);
  if (!match) return value;

  const path = match[1].trim().split('.');
  return path.reduce((obj, key) => obj?.[key], context);
}

// تحل كل القيم داخل كائن inputs
function resolveInputs(inputsConfig, context) {
  const resolved = {};
  for (const [key, val] of Object.entries(inputsConfig || {})) {
    resolved[key] = resolveValue(val, context);
  }
  return resolved;
}

async function runWorkflow(workflowPath, initialInput) {
  const workflowDef = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
  const run = createRun(workflowDef.name, initialInput);

  // الذاكرة المشتركة (State) أثناء التشغيل
  const context = {
    input: initialInput,
    steps: {},
  };

  try {
    for (const step of workflowDef.steps) {
      const agentFn = agents[step.agent];
      if (!agentFn) {
        throw new Error(`الوكيل غير موجود في السجل: ${step.agent}`);
      }

      const stepInputs = resolveInputs(step.inputs, context);
      console.log(`تشغيل الخطوة: ${step.id}...`);

      const output = await runStep(
        run,
        step.id,
        stepInputs,
        () => agentFn(stepInputs)
      );

      // حفظ نتيجة الخطوة في الذاكرة حتى تستفيد منها الخطوات الجاية
      context.steps[step.id] = output;
      console.log(output);
    }

    const lastStepId = workflowDef.steps[workflowDef.steps.length - 1].id;
    run.status = 'completed';
    run.output = context.steps[lastStepId];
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
