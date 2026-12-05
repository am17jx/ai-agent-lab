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

export interface BuilderStep {
  agent: string;
  // كل مدخل للـ Agent ← مصدره: "input.<حقل>" أو "steps.<خطوة>.<مخرج>"، أو "" إذا ما انختار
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
  inputs: Record<string, string>;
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

// المصدر ينفع للخطوة رقم index: حقل موجود، أو خطوة قبلها (مو بعدها)
export function sourceOk(state: BuilderState, index: number, source: string) {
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
    const mapped: Record<string, string> = {};
    for (const [name, source] of Object.entries(step.sources)) {
      // المصدر اللي ما ينفع (حقل انحذف، أو خطوة صارت بعدها) ما ينكتب
      if (!sourceOk(state, index, source)) continue;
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
