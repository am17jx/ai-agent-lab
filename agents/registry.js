const fs = require('fs');
const path = require('path');
const { runConfiguredAgent, validateAgentConfig } = require('../lib/configuredAgent');

// كل Agent ملف إعدادات بـ agents/config/<id>.json، وكلهم يشتغلون بنفس الكود (runConfiguredAgent).
// إضافة Agent = ملف إعدادات جديد (أو من شاشة الـ Agents)، بدون كود.
// الملفات تنقرأ كل مرة، فالـ Agent الجديد أو المعدّل يشتغل بدون إعادة تشغيل السيرفر
const CONFIG_DIR = path.join(__dirname, 'config');
const ID_PATTERN = /^[a-z0-9_]+$/; // يمنع بناء مسار ملف من مدخل مثل "../x"

const notFound = (id) => Object.assign(new Error(`الـ Agent غير موجود: ${JSON.stringify(id)}`), { code: 'AGENT_NOT_FOUND' });

// يرمي code: 'AGENT_NOT_FOUND' (السيرفر يرجع بيه 404)
function loadAgentConfig(id, dir = CONFIG_DIR) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw notFound(id);
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) throw notFound(id);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  try {
    validateAgentConfig(config);
    if (config.id !== id) throw new Error(`id لازم يكون "${id}" (نفس اسم الملف)`);
  } catch (err) {
    err.message = `agents/config/${id}.json: ${err.message}`;
    throw err;
  }
  return config;
}

function listAgentConfigs(dir = CONFIG_DIR) {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => loadAgentConfig(path.basename(f, '.json'), dir));
}

// سجل الوكلاء للمحرك: كل Agent دالة تشغّله بـ askClaude الحقيقي. options اختياري: { timeoutMs }
function loadAgents(dir = CONFIG_DIR) {
  const { askClaude } = require('../lib/askClaude');
  return Object.fromEntries(
    listAgentConfigs(dir).map((config) => [config.id, (inputs, options = {}) => runConfiguredAgent(config, inputs, { askClaude, ...options })])
  );
}

// create: إنشاء (409 إذا موجود)، وإلا تعديل (404 إذا مو موجود). ما فيه حذف: بدله active: false
function saveAgentConfig(config, { create }, dir = CONFIG_DIR) {
  try {
    validateAgentConfig(config);
  } catch (err) {
    throw Object.assign(err, { code: 'INVALID_AGENT' });
  }
  const file = path.join(dir, `${config.id}.json`);
  const text = `${JSON.stringify(config, null, 2)}\n`;
  if (!create) {
    if (!fs.existsSync(file)) throw notFound(config.id);
    fs.writeFileSync(file, text);
    return;
  }
  try {
    fs.writeFileSync(file, text, { flag: 'wx' }); // wx: يفشل إذا الملف موجود
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    throw Object.assign(new Error(`فيه Agent بنفس الـ id: ${config.id}`), { code: 'AGENT_EXISTS' });
  }
}

module.exports = { loadAgentConfig, listAgentConfigs, loadAgents, saveAgentConfig };
