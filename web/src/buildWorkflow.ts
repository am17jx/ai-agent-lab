import type { InputSpec } from './api';

// شاشة بناء الـ workflow: اللي بالشاشة (BuilderState)، وتحويله لتعريف بنفس شكل ملفات workflows/.
// بس تسلسل مستقيم: الشروط والحلقات والـ Handoff تنكتب بالـ JSON

export interface BuilderInput {
  name: string;
  label: string;
  type: InputSpec['type'];
  required: boolean;
  options: string; // للـ select: الخيارات مفصولة بفاصلة
}

// مصدر «بدون»: للمدخل الاختياري بالـ Agent، وقيمته null
export const NONE = 'none';

export interface BuilderStep {
  agent: string;
  // كل مدخل للـ Agent ← مصدره: "input.<حقل>" أو "steps.<خطوة>.<مخرج>" أو NONE، أو "" إذا ما انختار
  sources: Record<string, string>;
}

export interface BuilderState {
  id: string;
  name: string;
  description: string;
  inputs: BuilderInput[];
  steps: BuilderStep[]; // id الخطوة = اسم الـ Agent، فالـ Agent ما يتكرر
  approval: boolean;
}

export interface BuiltStep {
  id: string;
  type?: 'human_approval';
  agent?: string;
  inputs: Record<string, string | null>;
  next?: string;
}

export interface BuiltWorkflow {
  id: string;
  name: string;
  description: string;
  inputs: Record<string, InputSpec>;
  steps: BuiltStep[];
}

const splitOptions = (text: string) => text.split(/[,،]/).map((o) => o.trim()).filter(Boolean);
const arabicNumber = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

// المصدر ينفع للخطوة رقم index: «بدون»، أو حقل موجود، أو خطوة قبلها (مو بعدها)
export function sourceOk(state: BuilderState, index: number, source: string) {
  if (source === NONE) return true; // الشاشة تعرضه بس للمدخل الاختياري
  const [kind, name] = source.split('.');
  if (kind === 'input') return state.inputs.some((f) => f.name === name);
  if (kind === 'steps') return state.steps.slice(0, index).some((s) => s.agent === name);
  return false;
}

// دالة نقية: نفس الحالة ترجع نفس التعريف
export function buildWorkflow(state: BuilderState): BuiltWorkflow {
  const inputs: Record<string, InputSpec> = {};
  for (const field of state.inputs) {
    inputs[field.name] = {
      label: field.label,
      type: field.type,
      required: field.required,
      ...(field.type === 'select' ? { options: splitOptions(field.options) } : {}),
    };
  }

  const steps: BuiltStep[] = state.steps.map((step, index) => {
    const mapped: Record<string, string | null> = {};
    for (const [name, source] of Object.entries(step.sources)) {
      // المصدر اللي ما ينفع (حقل انحذف، أو خطوة صارت بعدها) ما ينكتب
      if (!sourceOk(state, index, source)) continue;
      if (source === NONE) {
        mapped[name] = null;
        continue;
      }
      // المحرك يطلب {{input.x?}} للحقل الاختياري
      const optional = source.startsWith('input.') && !inputs[source.slice('input.'.length)].required;
      mapped[name] = `{{${source}${optional ? '?' : ''}}}`;
    }
    return { id: step.agent, agent: step.agent, inputs: mapped };
  });

  // الموافقة بالنهاية تعرض مخرج آخر خطوة كامل
  if (state.approval && steps.length > 0) {
    steps.push({ id: 'approval', type: 'human_approval', inputs: { result: `{{steps.${steps[steps.length - 1].id}}}` } });
  }
  steps.forEach((step, i) => {
    if (i < steps.length - 1) step.next = steps[i + 1].id;
  });

  return { id: state.id, name: state.name, description: state.description, inputs, steps };
}

// مشاكل قبل الحفظ، وكل رسالة تقول وين المشكلة. نفس فحوصات السيرفر، بس السيرفر ما يعرف ترتيب الحقول بالشاشة
export function builderProblems(state: BuilderState): string[] {
  const problems: string[] = [];
  if (!state.name.trim()) problems.push('الاسم بالمعلومات فاضي');
  if (!/^[a-z0-9_-]+$/.test(state.id)) problems.push('الـ id بالمعلومات لازم يكون حروف إنجليزية صغيرة وأرقام و - و _ بس');
  if (!state.description.trim()) problems.push('الوصف بالمعلومات فاضي');

  state.inputs.forEach((field, i) => {
    const where = `حقل رقم ${arabicNumber(i + 1)} بمدخلات المستخدم`;
    if (!field.name) problems.push(`${where} ما إله اسم`);
    else if (!/^\w+$/.test(field.name)) problems.push(`${where}: الاسم لازم يكون حروف إنجليزية وأرقام و _ بس`);
    else if (state.inputs.findIndex((f) => f.name === field.name) < i) problems.push(`${where}: الاسم ${field.name} مكرر`);
    if (!field.label.trim()) problems.push(`${where} ما إله عنوان`);
    if (field.type === 'select' && splitOptions(field.options).length === 0) problems.push(`${where}: القائمة ما بيها خيارات`);
  });

  if (state.steps.length === 0) problems.push('لازم خطوة وحدة على الأقل');
  state.steps.forEach((step, i) => {
    for (const [name, source] of Object.entries(step.sources)) {
      if (!sourceOk(state, i, source)) {
        problems.push(`الخطوة رقم ${arabicNumber(i + 1)} (${step.agent}): المدخل ${name} ما إله مصدر`);
      }
    }
  });
  return problems;
}

// نفس القيمة بغض النظر عن ترتيب المفاتيح
function sameJson(a: unknown, b: unknown): boolean {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, sorted(x)]))
    : v;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

// العكس: ملف workflow ← حالة شاشة البناء، حتى يتعدل بنفس الشاشة.
// null إذا الشاشة ما تقدر تمثّله (شروط أو حلقات أو Handoff أو أدوات): نتأكد إن إعادة بنائه تطلع نفس الملف بالضبط
export function toBuilderState(def: BuiltWorkflow): BuilderState | null {
  const last = def.steps[def.steps.length - 1];
  const approval = last?.type === 'human_approval';
  const state: BuilderState = {
    id: def.id,
    name: def.name,
    description: def.description,
    inputs: Object.entries(def.inputs).map(([name, spec]) => ({
      name,
      label: spec.label,
      type: spec.type,
      required: spec.required === true,
      options: spec.options?.join('، ') ?? '',
    })),
    steps: (approval ? def.steps.slice(0, -1) : def.steps).map((step) => ({
      agent: String(step.agent),
      // "{{input.x?}}" ← "input.x"، و null ← «بدون»
      sources: Object.fromEntries(
        Object.entries(step.inputs ?? {}).map(([name, value]) => [name, value === null ? NONE : String(value).replace(/^\{\{|\??\}\}$/g, '')])
      ),
    })),
    approval,
  };
  return sameJson(buildWorkflow(state), def) ? state : null;
}
