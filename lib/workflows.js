// كل workflow ملف workflows/<id>.json. الـ agents (agents/config/) والأدوات (tools/) مشتركة بينهم.
// هنا نتأكد من بيانات الـ workflow (id و name و description و inputs)، وباقي التعريف يفحصه validateWorkflow بالمحرك
const fs = require('fs');
const path = require('path');
const { validateWorkflow } = require('./engine');

const WORKFLOWS_DIR = path.join(__dirname, '..', 'workflows');
const ID_PATTERN = /^[a-z0-9_-]+$/; // يمنع بناء مسار ملف من مدخل مثل "../x"

const notFound = (id) =>
  Object.assign(new Error(`الـ workflow غير موجود: ${JSON.stringify(id)}`), { code: 'WORKFLOW_NOT_FOUND' });

function checkMetadata(def, id) {
  const where = `workflows/${id}.json`;
  if (def?.id !== id) throw new Error(`${where}: id لازم يكون "${id}" (نفس اسم الملف)`);
  for (const field of ['name', 'description']) {
    if (typeof def[field] !== 'string' || !def[field].trim()) throw new Error(`${where}: ${field} مطلوب (نص)`);
  }
  if (typeof def.inputs !== 'object' || def.inputs === null || Array.isArray(def.inputs)) {
    throw new Error(`${where}: inputs مطلوب (كائن)`);
  }
}

// مسار ملف workflow موجود. يرمي code: 'WORKFLOW_NOT_FOUND' (السيرفر يرجع بيه 404)
function workflowFile(id, dir) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw notFound(id);
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) throw notFound(id);
  return file;
}

function loadWorkflow(id, dir = WORKFLOWS_DIR) {
  const def = JSON.parse(fs.readFileSync(workflowFile(id, dir), 'utf8'));
  checkMetadata(def, id);
  return def;
}

function listWorkflows(dir = WORKFLOWS_DIR) {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => loadWorkflow(path.basename(f, '.json'), dir));
}

// أخطاء تعريف workflow جديد (من شاشة البناء)، كقائمة. فاضية = صالح.
// validateWorkflow يوقف عند أول خطأ، فمنه يجي خطأ واحد بس
function workflowErrors(def, agents, tools) {
  if (typeof def !== 'object' || def === null || Array.isArray(def)) return ['التعريف لازم يكون كائن JSON'];
  const errors = [];
  if (typeof def.id !== 'string' || !ID_PATTERN.test(def.id)) {
    errors.push('id مطلوب: حروف إنجليزية صغيرة وأرقام و - و _ بس');
  }
  for (const field of ['name', 'description']) {
    if (typeof def[field] !== 'string' || !def[field].trim()) errors.push(`${field} مطلوب (نص)`);
  }
  if (typeof def.inputs !== 'object' || def.inputs === null || Array.isArray(def.inputs)) {
    errors.push('inputs مطلوب (كائن)');
  }
  try {
    validateWorkflow(def, agents, tools);
  } catch (err) {
    errors.push(err.message);
  }
  return errors;
}

// يحفظ workflow بـ workflows/<id>.json. create: جديد (ما يكتب فوق ملف موجود)، وإلا تعديل ملف موجود
function saveWorkflow(def, { agents, tools }, dir = WORKFLOWS_DIR, { create = true } = {}) {
  const errors = workflowErrors(def, agents, tools);
  if (errors.length > 0) {
    throw Object.assign(new Error('تعريف الـ workflow فيه أخطاء'), { code: 'INVALID_WORKFLOW', errors });
  }
  if (!create) {
    fs.writeFileSync(workflowFile(def.id, dir), `${JSON.stringify(def, null, 2)}\n`);
    return;
  }
  try {
    // wx: يفشل إذا الملف موجود
    fs.writeFileSync(path.join(dir, `${def.id}.json`), `${JSON.stringify(def, null, 2)}\n`, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    throw Object.assign(new Error(`فيه workflow بنفس الـ id: ${def.id}`), { code: 'WORKFLOW_EXISTS' });
  }
}

// يحذف الملف. التنفيذات القديمة ما تتأثر: كل تنفيذ محفوظ وياه نسخة من التعريف (definition)
function deleteWorkflow(id, dir = WORKFLOWS_DIR) {
  fs.unlinkSync(workflowFile(id, dir));
}

module.exports = { WORKFLOWS_DIR, loadWorkflow, listWorkflows, saveWorkflow, deleteWorkflow };
