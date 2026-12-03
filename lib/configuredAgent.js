// Agent عام يشتغل من ملف إعدادات (agents/config/<id>.json) بدل كود خاص لكل Agent.
// ما يتصل بـ Claude بنفسه: askClaude ينمرر من برا (الـ registry يمرر الحقيقي، والاختبارات وهمي).

const TYPE_LABELS = { string: 'نص', boolean: 'true أو false' };
const TEMPLATE_VAR = /\{\{([^{}]*)\}\}/g;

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

async function runConfiguredAgent(config, inputs, { askClaude }) {
  const prompt = buildPrompt(config, inputs);
  const raw = await askClaude(prompt, { systemPrompt: config.instructions });
  try {
    return validateOutput(JSON.parse(raw.replace(/```json|```/g, '').trim()), config.output);
  } catch (err) {
    err.raw = raw; // الجواب الخام ينحفظ بالسجل عند الفشل (runLogger)
    throw err;
  }
}

module.exports = { formatInstructions, buildPrompt, validateOutput, runConfiguredAgent };
