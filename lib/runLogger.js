const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RUNS_DIR = path.join(__dirname, '..', 'runs');

// ينشئ سجل جديد لتنفيذ واحد
function createRun(workflowName, input) {
  return {
    id: crypto.randomUUID(),
    workflow: workflowName,
    status: 'running',
    input,
    output: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    steps: [],
  };
}

// يشغّل خطوة وحدة ويسجّل دخلها وخرجها ونتيجتها
async function runStep(run, stepName, input, fn) {
  const step = {
    name: stepName,
    status: 'running',
    input,
    output: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  run.steps.push(step);

  try {
    step.output = await fn();
    step.status = 'succeeded';
    return step.output;
  } catch (err) {
    step.status = 'failed';
    step.error = err.message;
    if (err.raw !== undefined) step.raw = err.raw; // الجواب الخام للنموذج عند فشل التحويل
    throw err;
  } finally {
    step.finishedAt = new Date().toISOString();
  }
}

// يحفظ السجل بملف JSON داخل مجلد runs
function saveRun(run) {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const file = path.join(RUNS_DIR, `${run.id}.json`);
  fs.writeFileSync(file, JSON.stringify(run, null, 2), 'utf8');
  return file;
}

module.exports = { createRun, runStep, saveRun };
