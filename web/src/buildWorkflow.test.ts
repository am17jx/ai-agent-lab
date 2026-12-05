import { describe, expect, test } from 'vitest';
import { NONE, buildWorkflow, builderProblems, toBuilderState, type BuilderState } from './buildWorkflow';

const base: BuilderState = {
  id: 'plan-and-code',
  name: 'خطة وكود',
  description: 'يخطط ويكتب الكود',
  inputs: [
    { name: 'problem', label: 'المشكلة', type: 'textarea', required: true, options: '' },
    { name: 'language', label: 'اللغة', type: 'select', required: true, options: 'JavaScript، Python' },
  ],
  steps: [
    { agent: 'planner', sources: { problem: 'input.problem' } },
    { agent: 'developer', sources: { problem: 'input.problem', language: 'input.language' } },
  ],
  approval: true,
};

describe('buildWorkflow', () => {
  test('خطوتين مع موافقة: كل خطوة next للي بعدها، والموافقة بالنهاية تعرض مخرج آخر خطوة', () => {
    const def = buildWorkflow(base);
    expect(def.inputs).toEqual({
      problem: { label: 'المشكلة', type: 'textarea', required: true },
      language: { label: 'اللغة', type: 'select', required: true, options: ['JavaScript', 'Python'] },
    });
    expect(def.steps).toEqual([
      { id: 'planner', agent: 'planner', inputs: { problem: '{{input.problem}}' }, next: 'developer' },
      {
        id: 'developer',
        agent: 'developer',
        inputs: { problem: '{{input.problem}}', language: '{{input.language}}' },
        next: 'approval',
      },
      { id: 'approval', type: 'human_approval', inputs: { result: '{{steps.developer}}' } },
    ]);
  });

  test('بدون موافقة: آخر خطوة بدون next، وما فيه خطوة human_approval', () => {
    const def = buildWorkflow({ ...base, approval: false });
    expect(def.steps.map((s) => s.id)).toEqual(['planner', 'developer']);
    expect(def.steps[0].next).toBe('developer');
    expect(def.steps[1].next).toBeUndefined();
  });

  test('ربط مدخل بمخرج خطوة قبله، والحقل الاختياري ينكتب بـ ?', () => {
    const def = buildWorkflow({
      ...base,
      inputs: [...base.inputs, { name: 'context', label: 'السياق', type: 'textarea', required: false, options: '' }],
      steps: [
        // مخرج خطوة بعدها ما ينفع، فما ينكتب
        { agent: 'planner', sources: { problem: 'input.problem', context: 'input.context', plan: 'steps.developer.code' } },
        { agent: 'developer', sources: { plan: 'steps.planner.plan' } },
      ],
    });
    expect(def.steps[0].inputs).toEqual({ problem: '{{input.problem}}', context: '{{input.context?}}' });
    expect(def.steps[1].inputs).toEqual({ plan: '{{steps.planner.plan}}' });
  });

  test('مصدر «بدون» للمدخل الاختياري ينكتب null', () => {
    const def = buildWorkflow({ ...base, steps: [{ agent: 'developer', sources: { problem: 'input.problem', feedback: NONE } }] });
    expect(def.steps[0].inputs).toEqual({ problem: '{{input.problem}}', feedback: null });
    expect(builderProblems({ ...base, steps: [{ agent: 'developer', sources: { feedback: NONE } }] })).toEqual([]);
  });
});

describe('builderProblems', () => {
  test('كل رسالة تقول وين المشكلة', () => {
    const problems = builderProblems({
      ...base,
      name: '',
      inputs: [base.inputs[0], { name: '', label: 'x', type: 'text', required: true, options: '' }],
      steps: [{ agent: 'planner', sources: { problem: 'input.problem', context: '' } }],
    });
    expect(problems).toEqual([
      'الاسم بالمعلومات فاضي',
      'حقل رقم ٢ بمدخلات المستخدم ما إله اسم',
      'الخطوة رقم ١ (planner): المدخل context ما إله مصدر',
    ]);
    expect(builderProblems(base)).toEqual([]);
  });
});

describe('toBuilderState', () => {
  test('workflow مستقيم يرجع لنفس حالة الشاشة، حتى يتعدل بيها', () => {
    const state: BuilderState = { ...base, steps: [...base.steps.slice(0, 1), { agent: 'developer', sources: { plan: 'steps.planner.plan', feedback: NONE } }] };
    expect(toBuilderState(buildWorkflow(state))).toEqual(state);
  });

  test('بيه شرط أو أداة: null (يتعدل كـ JSON)', () => {
    const def = buildWorkflow(base);
    expect(toBuilderState({ ...def, steps: [{ ...def.steps[0], next: undefined }, ...def.steps.slice(1)] })).toBeNull();
    expect(toBuilderState({ ...def, steps: [{ id: 'order', tool: 'lookupOrder', inputs: {} } as never, ...def.steps] })).toBeNull();
  });
});
