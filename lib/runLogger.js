const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// مجلد السجلات: runs/ بالمشروع، أو RUNS_DIR إذا انضبط (مفيد للاختبارات والأوامر)
const RUNS_DIR = process.env.RUNS_DIR ? path.resolve(process.env.RUNS_DIR) : path.join(__dirname, '..', 'runs');

// رقم التنفيذ لازم يكون UUID: يمنع بناء مسار ملف من مدخل مثل "../../x" (path traversal)
const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN_FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i;

// ينشئ سجل جديد لتنفيذ واحد. extra: حقول إضافية (مثل نسخة التعريف وحالة الاستئناف)
function createRun(workflowName, input, extra = {}) {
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
    ...extra,
  };
}

// يبدأ خطوة ويضيفها للسجل بحالة running. extra: حقول إضافية للسجل (مثل fallback)
function startStep(run, stepName, input, extra = {}) {
  const step = {
    name: stepName,
    status: 'running',
    input,
    output: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    ...extra,
  };
  run.steps.push(step);
  return step;
}

function finishStep(step, output) {
  step.output = output;
  step.status = 'succeeded';
  step.finishedAt = new Date().toISOString();
  return output;
}

function failStep(step, err) {
  step.status = 'failed';
  step.error = err.message;
  if (err.raw !== undefined) step.raw = err.raw; // الجواب الخام للنموذج عند فشل التحويل
  step.finishedAt = new Date().toISOString();
}

// يشغّل خطوة وحدة ويسجّل دخلها وخرجها ونتيجتها
async function runStep(run, stepName, input, fn, extra = {}) {
  const step = startStep(run, stepName, input, extra);
  let output;
  try {
    output = await fn();
  } catch (err) {
    failStep(step, err);
    throw err;
  }
  return finishStep(step, output);
}

// يحفظ السجل بكتابة ذرية: نكتب ملف مؤقت بنفس المجلد ثم rename فوق الملف الأصلي.
// rename بنفس نظام الملفات ذري، فاللي يقرأ السجل يشوف النسخة القديمة كاملة أو الجديدة كاملة،
// وما يشوف ملف نصه مكتوب أبدًا (مثلًا إذا انقطع البرنامج بنص الكتابة).
function saveRun(run, dir = RUNS_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${run.id}.json`);
  const content = JSON.stringify(run, null, 2);
  const tmp = path.join(dir, `.${run.id}.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw err;
  }
  return file;
}

// الخطأين يحملون code: 'RUN_NOT_FOUND' (السيرفر يرجع بيه 404)
function loadRun(runId, dir = RUNS_DIR) {
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId)) {
    throw Object.assign(new Error(`رقم التنفيذ غير صالح: ${JSON.stringify(runId)}`), { code: 'RUN_NOT_FOUND' });
  }
  const file = path.join(dir, `${runId}.json`);
  if (!fs.existsSync(file)) {
    throw Object.assign(new Error(`التنفيذ غير موجود: ${runId}`), { code: 'RUN_NOT_FOUND' });
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// كل السجلات بالمجلد. يتجاهل الملفات المؤقتة وأي ملف مو سجل، ويعدّ الملفات التالفة بدل ما يوقف
function listRuns(dir = RUNS_DIR) {
  if (!fs.existsSync(dir)) return { runs: [], unreadable: 0 };
  const runs = [];
  let unreadable = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!RUN_FILE_PATTERN.test(name)) continue;
    try {
      runs.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
    } catch {
      unreadable++;
    }
  }
  return { runs, unreadable };
}

module.exports = {
  RUNS_DIR,
  createRun,
  startStep,
  finishStep,
  failStep,
  runStep,
  saveRun,
  loadRun,
  listRuns,
};
