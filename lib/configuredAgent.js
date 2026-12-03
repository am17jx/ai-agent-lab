const fs = require('fs');
const path = require('path');

// Agent عام يشتغل من ملف إعدادات (agents/config/<id>.json) بدل كود خاص لكل Agent.
// هذا الملف ما يتصل بـ Claude بنفسه: askClaude ينمرر من برا (الـ registry يمرر الحقيقي، والاختبارات وهمي).

const ALLOWED_MODELS = ['sonnet', 'haiku']; // يروح لـ claude كـ --model. أي قيمة غيرها ترفض
const VALUE_TYPES = ['string', 'number', 'boolean'];
const INPUT_TYPES = [...VALUE_TYPES, 'object'];
const CONFIG_KEYS = ['id', 'description', 'active', 'model', 'instructions', 'prompt', 'inputs', 'output'];
const TYPE_LABELS = { string: 'نص', number: 'رقم', boolean: 'true أو false', object: 'كائن' };

const TEMPLATE_VAR = /\{\{([^{}]*)\}\}/g;
const INPUT_REF = /^\s*inputs\.([A-Za-z_][A-Za-z0-9_]*)\s*$/;

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const matchesType = (value, type) =>
  type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeof value === type;

// ---------- التحقق من الإعدادات ----------

// يرمي إذا الإعدادات مو بالشكل الصحيح. expectedId: اسم الـ Agent بالـ registry (اسم الملف)
function validateAgentConfig(config, expectedId) {
  const name = isPlainObject(config) && typeof config.id === 'string' ? config.id : expectedId;
  const fail = (msg) => { throw new Error(`إعدادات الـ Agent "${name}": ${msg}`); };

  if (!isPlainObject(config)) fail('لازم تكون كائن');
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(key)) fail(`حقل غير معروف: ${key}`); // يمسك الأخطاء الإملائية مثل "modle"
  }

  if (typeof config.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(config.id)) fail('id لازم يكون نص (حروف وأرقام و _ و -)');
  if (expectedId !== undefined && config.id !== expectedId) fail(`id ما يطابق اسم الملف (${expectedId}.json)`);
  if (!isNonEmptyString(config.description)) fail('description مطلوب (نص)');
  if (typeof config.active !== 'boolean') fail('active لازم يكون true أو false');
  if (config.model !== undefined && !ALLOWED_MODELS.includes(config.model)) {
    fail(`model غير مسموح: ${JSON.stringify(config.model)} (المسموح: ${ALLOWED_MODELS.join('، ')})`);
  }
  if (!isNonEmptyString(config.instructions)) fail('instructions مطلوبة (نص)');
  if (!isNonEmptyString(config.prompt)) fail('prompt مطلوب (نص)');

  if (!isPlainObject(config.inputs)) fail('inputs لازم يكون كائن');
  for (const [input, spec] of Object.entries(config.inputs)) {
    const where = `المدخل "${input}"`;
    if (!isPlainObject(spec)) fail(`${where} لازم يكون كائن { type, required }`);
    for (const key of Object.keys(spec)) {
      if (!['type', 'required', 'fields'].includes(key)) fail(`${where}: حقل غير معروف: ${key}`);
    }
    if (!INPUT_TYPES.includes(spec.type)) fail(`${where}: type لازم يكون وحد من: ${INPUT_TYPES.join('، ')}`);
    if (typeof spec.required !== 'boolean') fail(`${where}: required لازم يكون true أو false`);
    if (spec.type === 'object') {
      // الكائن لازم يحدد حقوله: ما ينطبع بالـ prompt غير الحقول المعرّفة (تقليل البيانات)
      if (!isPlainObject(spec.fields) || Object.keys(spec.fields).length === 0) {
        fail(`${where}: الكائن لازم يحدد fields (الحقول اللي تنطبع بالـ prompt فقط)`);
      }
      for (const [field, type] of Object.entries(spec.fields)) {
        if (!VALUE_TYPES.includes(type)) fail(`${where}: نوع الحقل "${field}" لازم يكون وحد من: ${VALUE_TYPES.join('، ')}`);
      }
    } else if (spec.fields !== undefined) {
      fail(`${where}: fields للكائنات فقط`);
    }
  }

  if (!isPlainObject(config.output) || Object.keys(config.output).length === 0) fail('output لازم يكون كائن بيه حقل واحد على الأقل');
  for (const [field, spec] of Object.entries(config.output)) {
    const where = `حقل المخرج "${field}"`;
    if (!isPlainObject(spec)) fail(`${where} لازم يكون كائن { type }`);
    for (const key of Object.keys(spec)) {
      if (!['type', 'enum', 'nullable'].includes(key)) fail(`${where}: حقل غير معروف: ${key}`);
    }
    if (!VALUE_TYPES.includes(spec.type)) fail(`${where}: type لازم يكون وحد من: ${VALUE_TYPES.join('، ')}`);
    if (spec.nullable !== undefined && typeof spec.nullable !== 'boolean') fail(`${where}: nullable لازم يكون true أو false`);
    if (spec.enum !== undefined) {
      if (!Array.isArray(spec.enum) || spec.enum.length === 0) fail(`${where}: enum لازم تكون قائمة مو فاضية`);
      if (!spec.enum.every((v) => matchesType(v, spec.type))) fail(`${where}: كل قيم enum لازم تكون من نوع ${spec.type}`);
    }
  }

  // كل متغير بالقالب لازم يكون {{inputs.x}} و x معرّف بـ inputs
  for (const [, expr] of config.prompt.matchAll(TEMPLATE_VAR)) {
    const ref = expr.match(INPUT_REF);
    if (!ref) fail(`متغير بصيغة غير مدعومة بالقالب: {{${expr}}} (المدعوم: {{inputs.x}})`);
    if (!Object.hasOwn(config.inputs, ref[1])) fail(`المتغير {{inputs.${ref[1]}}} بالقالب مو معرّف بـ inputs`);
  }
}

// يرمي إذا الـ Agent ما يصلح للتشغيل: الشكل غلط، أو مو active
function assertUsable(config, expectedId) {
  validateAgentConfig(config, expectedId);
  if (config.active !== true) throw new Error(`الـ Agent "${config.id}" مو active`);
}

// لـ validateWorkflow: إعدادات الـ Agent صالحة، وinputs الخطوة تطابق اللي يتوقعه.
// كله قبل أي طلب لـ Claude.
function validateAgentStep(step, config) {
  try {
    assertUsable(config, step.agent);
  } catch (err) {
    throw new Error(`الخطوة "${step.id}": ${err.message}`);
  }
  const given = Object.keys(step.inputs ?? {});
  for (const [input, spec] of Object.entries(config.inputs)) {
    if (spec.required && !given.includes(input)) {
      throw new Error(`الخطوة "${step.id}": المدخل المطلوب "${input}" للـ Agent "${config.id}" ما انمرر بـ inputs`);
    }
  }
  for (const input of given) {
    if (!Object.hasOwn(config.inputs, input)) {
      throw new Error(`الخطوة "${step.id}": المدخل "${input}" مو معرّف بإعدادات الـ Agent "${config.id}"`);
    }
  }
}

// ---------- بناء الـ prompt ----------

// القيم تنحط داخل وسوم (مثل <complaint>)، فنمنع أي قيمة تسكّر الوسم أو تفتح وسم جديد
const escapeTags = (text) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

// يتحقق من المدخلات ويحوّل كل وحد لنص. الكائن ينطبع JSON بحقوله المعرّفة فقط
function renderInputs(config, inputs = {}) {
  const rendered = {};
  for (const [input, spec] of Object.entries(config.inputs)) {
    const value = inputs[input];
    if (value === undefined || value === null) {
      if (spec.required) throw new Error(`الـ Agent "${config.id}": المدخل المطلوب "${input}" ناقص`);
      rendered[input] = ''; // اختياري وما موجود: الوسم يبقى فاضي
      continue;
    }
    const wrongType = () => new Error(`الـ Agent "${config.id}": المدخل "${input}" لازم يكون ${TYPE_LABELS[spec.type]}`);
    if (spec.type === 'object') {
      if (!isPlainObject(value)) throw wrongType();
      const picked = {};
      for (const [field, type] of Object.entries(spec.fields)) {
        if (value[field] === undefined) continue;
        if (!matchesType(value[field], type)) {
          throw new Error(`الـ Agent "${config.id}": الحقل "${input}.${field}" لازم يكون ${TYPE_LABELS[type]}`);
        }
        picked[field] = value[field];
      }
      rendered[input] = escapeTags(JSON.stringify(picked));
    } else {
      if (!matchesType(value, spec.type)) throw wrongType();
      rendered[input] = escapeTags(String(value));
    }
  }
  return rendered;
}

// تعليمات صيغة الـ JSON، مولّدة من output حتى تبقى مطابقة للتحقق دائمًا
function formatInstructions(output) {
  const lines = Object.entries(output).map(([field, spec]) => {
    let line = `- "${field}": ${TYPE_LABELS[spec.type]}`;
    if (spec.enum) line += `، قيمته وحدة من: ${spec.enum.map((v) => JSON.stringify(v)).join('، ')}`;
    if (spec.nullable) line += '، أو null';
    return line;
  });
  return ['ارجع JSON فقط: كائن واحد، بدون أي نص قبله أو بعده، وبدون علامات ```.', 'الحقول كلها مطلوبة:', ...lines].join('\n');
}

// الـ prompt اللي يروح على stdin: القالب بعد التعويض، وبعده تعليمات الصيغة.
// instructions ما تدخل هنا: تروح كـ --system-prompt
function buildPrompt(config, inputs) {
  const rendered = renderInputs(config, inputs);
  const body = config.prompt.replace(TEMPLATE_VAR, (whole, expr) => {
    const ref = expr.match(INPUT_REF);
    if (!ref || !Object.hasOwn(config.inputs, ref[1])) {
      throw new Error(`الـ Agent "${config.id}": متغير غير معرّف بالقالب: ${whole}`);
    }
    return rendered[ref[1]];
  });
  return `${body.trim()}\n\n${formatInstructions(config.output)}`;
}

// ---------- التحقق من المخرج ----------

// يرجع الحقول المعرّفة بـ output فقط. أي حقل زايد من النموذج ما يكمل للـ workflow
function validateOutput(result, output) {
  if (!isPlainObject(result)) throw new Error('المخرج لازم يكون كائن JSON');
  const clean = {};
  for (const [field, spec] of Object.entries(output)) {
    const value = result[field];
    if (value === undefined) throw new Error(`الحقل ناقص: ${field}`);
    if (value === null) {
      if (!spec.nullable) throw new Error(`الحقل ${field} ما يقبل null`);
      clean[field] = null;
      continue;
    }
    if (!matchesType(value, spec.type)) {
      throw new Error(`الحقل ${field} لازم يكون ${TYPE_LABELS[spec.type]}، ووصل: ${JSON.stringify(value)}`);
    }
    if (spec.type === 'string' && value.trim() === '') throw new Error(`الحقل ناقص: ${field} (نص فاضي)`);
    if (spec.enum && !spec.enum.includes(value)) {
      throw new Error(`قيمة الحقل ${field} مو من المسموح (${spec.enum.join('، ')}): ${JSON.stringify(value)}`);
    }
    clean[field] = value;
  }
  return clean;
}

function parseAgentOutput(raw, output) {
  try {
    const cleaned = String(raw).replace(/```json|```/g, '').trim();
    return validateOutput(JSON.parse(cleaned), output);
  } catch (err) {
    err.raw = raw; // الجواب الخام ينحفظ بالسجل عند الفشل (runLogger)
    throw err;
  }
}

// ---------- التشغيل ----------

async function runConfiguredAgent(config, inputs, { askClaude } = {}) {
  assertUsable(config);
  if (typeof askClaude !== 'function') throw new Error('runConfiguredAgent يحتاج askClaude');

  const prompt = buildPrompt(config, inputs);
  const options = { systemPrompt: config.instructions };
  if (config.model !== undefined) options.model = config.model;

  const raw = await askClaude(prompt, options);
  return parseAgentOutput(raw, config.output);
}

// يقرأ كل agents/config/*.json. المفتاح = اسم الملف، و validateAgentConfig يتأكد إنه يطابق id.
// ما يتحقق هنا: validateWorkflow يتحقق من الـ Agents المستخدمة فقط
function loadAgentConfigs(dir) {
  const configs = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    try {
      configs[path.basename(file, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      throw new Error(`ملف إعدادات Agent ما ينقرأ: ${file}: ${err.message}`);
    }
  }
  return configs;
}

module.exports = {
  ALLOWED_MODELS,
  validateAgentConfig,
  validateAgentStep,
  buildPrompt,
  formatInstructions,
  validateOutput,
  parseAgentOutput,
  runConfiguredAgent,
  loadAgentConfigs,
};
