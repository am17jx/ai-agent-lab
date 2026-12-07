// Agent عام يشتغل من ملف إعدادات (agents/config/<id>.json) بدل كود خاص لكل Agent.
// ما يتصل بـ Claude بنفسه: askClaude ينمرر من برا (الـ registry يمرر الحقيقي، والاختبارات وهمي).

const TYPE_LABELS = { string: 'نص', boolean: 'true أو false' };
const TEMPLATE_VAR = /\{\{([^{}]*)\}\}/g;
const CONFIG_KEYS = ['id', 'description', 'active', 'model', 'effort', 'instructions', 'prompt', 'inputs', 'output'];
// مستوى الجهد (claude --effort): كل ما يعلى يفكر أكثر، ويطول ويكلّف أكثر
const EFFORTS = ['low', 'medium', 'high'];
const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// إعدادات Agent: ملف بـ agents/config/ (الـ registry) أو من شاشة الـ Agents (السيرفر). يرمي أول خطأ برسالة واضحة
function validateAgentConfig(config) {
  const fail = (message) => { throw new Error(message); };
  if (!isPlainObject(config)) fail('الإعدادات لازم تكون كائن JSON');
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(key)) fail(`حقل غير معروف: ${key} (المسموح: ${CONFIG_KEYS.join('، ')})`);
  }
  if (typeof config.id !== 'string' || !/^[a-z0-9_]+$/.test(config.id)) {
    fail('id لازم يكون حروف إنجليزية صغيرة وأرقام و _ بس');
  }
  for (const [field, label] of [['description', 'الوصف'], ['instructions', 'التعليمات'], ['prompt', 'قالب الرسالة']]) {
    if (typeof config[field] !== 'string' || !config[field].trim()) fail(`${label} (${field}) مطلوب`);
  }
  if (config.active !== undefined && typeof config.active !== 'boolean') fail('active لازم يكون true أو false');
  // اختياري: بدونه المودل الافتراضي. ما يبدأ بـ "-" حتى ما ينقرأ كخيار ثاني لـ claude
  if (config.model !== undefined && !(typeof config.model === 'string' && /^[a-z][\w.[\]-]*$/i.test(config.model))) {
    fail('model لازم يكون اسم مودل، مثل opus أو sonnet');
  }
  // اختياري: بدونه الافتراضي بإعدادات Claude Code
  if (config.effort !== undefined && !EFFORTS.includes(config.effort)) fail(`effort لازم يكون ${EFFORTS.join(' أو ')}`);

  if (!isPlainObject(config.inputs)) fail('المدخلات (inputs) مطلوبة: كائن، مثل { "text": { "required": true } }');
  for (const [name, spec] of Object.entries(config.inputs)) {
    if (!/^\w+$/.test(name)) fail(name ? `اسم المدخل ${name} لازم يكون حروف إنجليزية وأرقام و _ بس` : 'فيه مدخل ما إله اسم');
    if (!isPlainObject(spec) || typeof spec.required !== 'boolean') fail(`المدخل ${name}: required لازم يكون true أو false`);
  }
  // كل متغير بالقالب {{inputs.x}} ومعرّف بالمدخلات، وكل مدخل مستخدم بالقالب
  const used = new Set();
  for (const [whole, expr] of config.prompt.matchAll(TEMPLATE_VAR)) {
    const name = expr.trim().match(/^inputs\.(\w+)$/)?.[1];
    if (name === undefined) fail(`قالب الرسالة: ${whole} لازم يكون بصيغة {{inputs.x}}`);
    if (!Object.hasOwn(config.inputs, name)) fail(`قالب الرسالة يستخدم ${whole}، بس ${name} مو من المدخلات`);
    used.add(name);
  }
  for (const name of Object.keys(config.inputs)) {
    if (!used.has(name)) fail(`المدخل ${name} ما مستخدم بقالب الرسالة: أضف {{inputs.${name}}}`);
  }

  if (!isPlainObject(config.output) || Object.keys(config.output).length === 0) {
    fail('حقول المخرجات (output) مطلوبة: حقل واحد على الأقل');
  }
  for (const [field, spec] of Object.entries(config.output)) {
    if (!/^\w+$/.test(field)) fail(field ? `اسم حقل المخرج ${field} لازم يكون حروف إنجليزية وأرقام و _ بس` : 'فيه حقل مخرج ما إله اسم');
    const where = `حقل المخرج ${field}`;
    if (!isPlainObject(spec) || !Object.hasOwn(TYPE_LABELS, spec.type)) fail(`${where}: type لازم يكون string أو boolean`);
    if (spec.enum !== undefined && !(Array.isArray(spec.enum) && spec.enum.length > 0 && spec.enum.every((v) => typeof v === spec.type))) {
      fail(`${where}: enum لازم يكون قائمة مو فاضية، وكل قيمة بيها ${TYPE_LABELS[spec.type]}`);
    }
    if (spec.nullable !== undefined && typeof spec.nullable !== 'boolean') fail(`${where}: nullable لازم يكون true أو false`);
  }
}

// تعليمات صيغة الـ JSON، مولّدة من output حتى تبقى مطابقة للتحقق
function formatInstructions(output) {
  const lines = Object.entries(output).map(([field, spec]) => {
    let line = `- "${field}": ${TYPE_LABELS[spec.type]}`;
    if (spec.enum) line += `، قيمته وحدة من: ${spec.enum.map((v) => JSON.stringify(v)).join('، ')}`;
    if (spec.nullable) line += '، أو null';
    return line;
  });
  return ['ارجع JSON فقط: كائن واحد، بدون أي نص قبله أو بعده، وبدون علامات ```.', 'الحقول كلها مطلوبة:', ...lines].join('\n');
}

// الـ prompt اللي يروح على stdin: القالب بعد تعويض {{inputs.x}}، وبعده تعليمات الصيغة.
// null يخلي مكانه فاضي (مدخل اختياري ما موجود)، والكائن ينطبع JSON.
// instructions ما تدخل هنا: تروح كـ --system-prompt
function buildPrompt(config, inputs = {}) {
  const body = config.prompt.replace(TEMPLATE_VAR, (whole, expr) => {
    const name = expr.trim().match(/^inputs\.(\w+)$/)?.[1];
    const value = name !== undefined && Object.hasOwn(inputs, name) ? inputs[name] : undefined;
    if (value === undefined) throw new Error(`الـ Agent "${config.id}": متغير غير معرّف بالقالب: ${whole}`);
    if (value === null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
  return `${body.trim()}\n\n${formatInstructions(config.output)}`;
}

// كل حقل بـ output موجود، ونوعه صحيح، وقيمته ضمن enum إذا موجود. null مقبول بس للـ nullable
function validateOutput(result, output) {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw new Error('المخرج لازم يكون كائن JSON');
  }
  for (const [field, spec] of Object.entries(output)) {
    const value = result[field];
    if (value === undefined || value === '') throw new Error(`الحقل ناقص: ${field}`);
    if (value === null) {
      if (!spec.nullable) throw new Error(`الحقل ${field} ما يقبل null`);
      continue;
    }
    if (typeof value !== spec.type) {
      throw new Error(`الحقل ${field} لازم يكون ${TYPE_LABELS[spec.type]}، ووصل: ${JSON.stringify(value)}`);
    }
    if (spec.enum && !spec.enum.includes(value)) {
      throw new Error(`قيمة الحقل ${field} مو من المسموح (${spec.enum.join('، ')}): ${JSON.stringify(value)}`);
    }
  }
  return result;
}

// علامات ``` حول الجواب كله بس (أحيانًا يجي هيج). اللي داخل الـ JSON (مثل ملف markdown بيه ```) يبقى مثل ما هو
const unwrapFence = (text) => text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');

// timeoutMs (اختياري): مهلة غير الافتراضية لهالطلب، مثل team_editor اللي يكتب ملفات كاملة
async function runConfiguredAgent(config, inputs, { askClaude, timeoutMs }) {
  const prompt = buildPrompt(config, inputs);
  const options = { systemPrompt: config.instructions };
  if (config.model !== undefined) options.model = config.model; // بدونه: المودل الافتراضي
  if (config.effort !== undefined) options.effort = config.effort; // بدونه: الجهد الافتراضي
  if (timeoutMs !== undefined) options.timeoutMs = timeoutMs;
  const raw = await askClaude(prompt, options);
  try {
    return validateOutput(JSON.parse(unwrapFence(raw)), config.output);
  } catch (err) {
    err.raw = raw; // الجواب الخام ينحفظ بالسجل عند الفشل (runLogger)
    throw err;
  }
}

module.exports = { formatInstructions, buildPrompt, validateOutput, runConfiguredAgent, validateAgentConfig, EFFORTS };
