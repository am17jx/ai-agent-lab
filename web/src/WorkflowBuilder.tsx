import { useState, type ReactNode } from 'react';
import { createWorkflow, type AgentInfo } from './api';
import { NONE, buildWorkflow, builderProblems, sourceOk, type BuilderInput, type BuilderState } from './buildWorkflow';
import { loadedOnce, usePolling } from './usePolling';
import { LoadingLabel, ScreenTitle, Skeleton, card, cardTitle, field, labelText, linkButton, primaryButton } from './ui';

type Props = { onBack: () => void; onSaved: () => void };

const EMPTY: BuilderState = { id: '', name: '', description: '', inputs: [], steps: [], approval: true };
const NEW_INPUT: BuilderInput = { name: '', label: '', type: 'text', required: true, options: '' };

const iconButton =
  'flex size-9 items-center justify-center rounded-xl border border-line-strong bg-raised text-sm text-ink-muted transition-colors enabled:hover:text-ink disabled:opacity-30';
const dashedButton = 'rounded-xl border border-dashed px-3.5 py-2 text-[13px] transition-colors';

// شاشة بناء workflow: تسلسل مستقيم من Agents، وكل مدخل يختار مصدره. المعاينة تعرض الـ JSON اللي ينحفظ
export default function WorkflowBuilder({ onBack, onSaved }: Props) {
  const { data: agents, error: agentsError } = usePolling<AgentInfo[]>('/api/agents', loadedOnce);
  const [state, setState] = useState<BuilderState>(EMPTY);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const update = (patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch }));
  const agentOf = (id: string) => agents?.find((a) => a.id === id);
  const def = buildWorkflow(state);

  const problems = builderProblems(state); // الحفظ يبقى معطّل لحد ما تخلص
  const isOptional = (agent: string, input: string) =>
    agentOf(agent)?.inputs.find((x) => x.name === input)?.required === false;

  // ---- مدخلات المستخدم ----
  const setInput = (i: number, patch: Partial<BuilderInput>) =>
    setState((s) => ({ ...s, inputs: s.inputs.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));

  // ---- الخطوات ----
  function addStep(agent: AgentInfo) {
    setState((s) => {
      // المصدر الافتراضي: حقل بنفس الاسم، وإلا آخر خطوة قبلها عندها مخرج بنفس الاسم، وإلا «بدون» للاختياري
      const sources = Object.fromEntries(
        agent.inputs.map(({ name, required }) => {
          if (s.inputs.some((f) => f.name === name)) return [name, `input.${name}`];
          const prev = [...s.steps].reverse().find((st) => agentOf(st.agent)?.outputs.includes(name));
          return [name, prev ? `steps.${prev.agent}.${name}` : required ? '' : NONE];
        })
      );
      return { ...s, steps: [...s.steps, { agent: agent.id, sources }] };
    });
  }
  function moveStep(i: number, to: number) {
    setState((s) => {
      const steps = [...s.steps];
      [steps[i], steps[to]] = [steps[to], steps[i]];
      return { ...s, steps };
    });
  }
  const setSource = (i: number, name: string, source: string) =>
    setState((s) => ({
      ...s,
      steps: s.steps.map((st, j) => (j === i ? { ...st, sources: { ...st.sources, [name]: source } } : st)),
    }));

  async function save() {
    setSaving(true);
    setErrors([]);
    try {
      await createWorkflow(def);
      onSaved();
    } catch (err) {
      const list = (err as { errors?: string[] }).errors;
      setErrors(list ?? [err instanceof Error ? err.message : String(err)]);
      setSaving(false);
    }
  }

  return (
    <>
      <div>
        <button onClick={onBack} className={`mb-2 ${linkButton}`}>→ الـ Workflows</button>
        <ScreenTitle title="Workflow جديد">
          اختار Agents بالترتيب، وحدد كل واحد منين ياخذ مدخلاته. الشروط والحلقات والـ Handoff تبقى بالـ JSON.
        </ScreenTitle>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="١. المعلومات">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
              <TextField label="الاسم" value={state.name} onChange={(name) => update({ name })} />
              <TextField
                label="الـ id (اسم الملف)"
                hint="حروف إنجليزية صغيرة وأرقام و - و _"
                value={state.id}
                onChange={(id) => update({ id })}
                ltr
              />
            </div>
            <TextField label="الوصف" value={state.description} onChange={(description) => update({ description })} />
          </Section>

          <Section title="٢. مدخلات المستخدم" note="الحقول اللي تطلع بشاشة التشغيل.">
            {state.inputs.map((f, i) => (
              <div key={i} className="flex flex-wrap items-end gap-3 rounded-[14px] border border-line bg-raised px-4 py-3.5">
                <TextField label="الاسم" value={f.name} onChange={(name) => setInput(i, { name })} ltr small />
                <TextField label="العنوان" value={f.label} onChange={(label) => setInput(i, { label })} small />
                <label className={`space-y-1.5 ${labelText}`}>
                  <span>النوع</span>
                  <select value={f.type} onChange={(e) => setInput(i, { type: e.target.value as BuilderInput['type'] })} className={field}>
                    <option value="text">text</option>
                    <option value="textarea">textarea</option>
                    <option value="select">select</option>
                  </select>
                </label>
                {f.type === 'select' && (
                  <TextField label="الخيارات (بفاصلة)" value={f.options} onChange={(options) => setInput(i, { options })} small />
                )}
                <label className="flex items-center gap-2 py-3 text-[13px] text-ink-muted">
                  <input type="checkbox" checked={f.required} onChange={(e) => setInput(i, { required: e.target.checked })} className="size-4 accent-cerulean" />
                  مطلوب
                </label>
                <button
                  onClick={() => update({ inputs: state.inputs.filter((_, j) => j !== i) })}
                  aria-label={`احذف الحقل ${f.name}`}
                  className={`${iconButton} mb-0.5 text-danger`}
                >
                  ✕
                </button>
              </div>
            ))}
            <button onClick={() => update({ inputs: [...state.inputs, NEW_INPUT] })} className={`self-start border-line-bold text-ink-subtle hover:text-ink ${dashedButton}`}>
              + حقل
            </button>
          </Section>

          <Section title="٣. الخطوات">
            {state.steps.length === 0 && (
              <p className="rounded-[14px] border border-dashed border-line-strong p-6 text-center text-sm text-ink-subtle">
                ما فيه خطوات بعد. أضف أول Agent من تحت.
              </p>
            )}
            <ol className="flex flex-col gap-2.5">
              {state.steps.map((step, i) => (
                <li key={step.agent} className="space-y-3 rounded-[14px] border border-sky-deep bg-sky-night p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-cerulean text-[13px] font-semibold text-white">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <code dir="ltr" className="font-mono text-sm text-white">{step.agent}</code>
                        <p className="line-clamp-2 text-xs text-ink-subtle">{agentOf(step.agent)?.description}</p>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button onClick={() => moveStep(i, i - 1)} disabled={i === 0} aria-label={`حرّك ${step.agent} لفوق`} className={iconButton}>↑</button>
                      <button onClick={() => moveStep(i, i + 1)} disabled={i === state.steps.length - 1} aria-label={`حرّك ${step.agent} لجوه`} className={iconButton}>↓</button>
                      <button
                        onClick={() => update({ steps: state.steps.filter((_, j) => j !== i) })}
                        aria-label={`احذف ${step.agent}`}
                        className={`${iconButton} text-danger`}
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {Object.entries(step.sources).map(([name, source]) => (
                    <label key={name} className="flex flex-wrap items-center gap-2.5 text-[13px]">
                      <code dir="ltr" className="min-w-20 font-mono text-sky-light">{name}</code>
                      <span aria-hidden className="text-ink-subtle">←</span>
                      <select
                        value={sourceOk(state, i, source) ? source : ''}
                        onChange={(e) => setSource(i, name, e.target.value)}
                        aria-label={`مصدر ${name} للخطوة ${step.agent}`}
                        className={`flex-[1_1_200px] ${field} ${sourceOk(state, i, source) ? '' : 'border-neon-rose'}`}
                      >
                        <option value="">— اختار المصدر —</option>
                        {isOptional(step.agent, name) && <option value={NONE}>بدون (اختياري)</option>}
                        <optgroup label="مدخلات المستخدم">
                          {state.inputs.filter((f) => f.name).map((f) => (
                            <option key={f.name} value={`input.${f.name}`}>المستخدم: {f.name}</option>
                          ))}
                        </optgroup>
                        {state.steps.slice(0, i).map((prev) => (
                          <optgroup key={prev.agent} label={`مخرجات ${prev.agent}`}>
                            {agentOf(prev.agent)?.outputs.map((out) => (
                              <option key={out} value={`steps.${prev.agent}.${out}`}>{prev.agent}: {out}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                  ))}
                </li>
              ))}
            </ol>

            {agents === null ? (
              agentsError ? <p className="text-sm text-danger">{agentsError}</p> : <><LoadingLabel /><Skeleton className="h-9 w-2/3 rounded-xl" /></>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-ink-subtle">أضف Agent:</span>
                {agents.filter((a) => !state.steps.some((s) => s.agent === a.id)).map((a) => (
                  <button key={a.id} onClick={() => addStep(a)} dir="ltr" className={`border-cerulean font-mono text-sky-light hover:bg-cerulean/15 ${dashedButton}`}>
                    + {a.id}
                  </button>
                ))}
              </div>
            )}
          </Section>

          <section className={`${card} flex items-center justify-between gap-4`}>
            <div>
              <h2 className={cardTitle}>٤. موافقة بشرية بالنهاية</h2>
              <p className="mt-1 text-sm text-ink-subtle">التنفيذ يوقف وينتظر قرار إنسان قبل ما تنعتمد النتيجة.</p>
            </div>
            <Switch label="موافقة بشرية" on={state.approval} onChange={(approval) => update({ approval })} />
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-8">
          <Section title="المعاينة">
            <Chain state={state} />
            {problems.length > 0 && (
              <ul className="space-y-1 rounded-xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
                {problems.map((p) => <li key={p}>✕ {p}</li>)}
              </ul>
            )}
            {errors.length > 0 && (
              <ul role="alert" className="space-y-1 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">
                {errors.map((e) => <li key={e} dir="auto">{e}</li>)}
              </ul>
            )}
            <button onClick={save} disabled={problems.length > 0 || saving} className={primaryButton}>
              {saving ? 'جاري الحفظ…' : 'احفظ الـ Workflow'}
            </button>
          </Section>
          <Section title="الملف اللي راح ينحفظ">
            <pre dir="ltr" className="max-h-[360px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-jet p-3.5 font-mono text-[11px] leading-relaxed text-ink-muted">
              {JSON.stringify(def, null, 2)}
            </pre>
          </Section>
        </aside>
      </div>
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className={`${card} flex flex-col gap-4`}>
      <div>
        <h2 className={cardTitle}>{title}</h2>
        {note && <p className="mt-1 text-sm text-ink-subtle">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function TextField({ label, hint, value, onChange, ltr = false, small = false }: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  ltr?: boolean; // الـ id وأسماء الحقول إنجليزية
  small?: boolean;
}) {
  return (
    <label className={`space-y-1.5 ${labelText} ${small ? 'flex-[1_1_140px]' : 'block'}`}>
      <span>{label}</span>
      <input
        type="text"
        dir={ltr ? 'ltr' : 'auto'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} ${ltr ? 'font-mono' : ''}`}
      />
      {hint && <span className="block text-xs text-ink-subtle">{hint}</span>}
    </label>
  );
}

// مفتاح تشغيل وإطفاء. وردي لأن الموافقة قرار إنسان
function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[30px] w-[52px] shrink-0 rounded-full border transition-colors ${
        on ? 'border-neon-rose bg-neon-rose/30' : 'border-line-bold bg-raised'
      }`}
    >
      <span
        className={`absolute top-[3px] size-[22px] rounded-full transition-[inset-inline-start] ${
          on ? 'start-[25px] bg-neon-rose' : 'start-[3px] bg-ink-subtle'
        }`}
      />
    </button>
  );
}

// رسم السلسلة من فوق لجوه: المدخلات، والخطوات، والموافقة، والنتيجة
function Chain({ state }: { state: BuilderState }) {
  const plain = 'border-line-bold bg-raised text-ink-muted';
  const nodes = [
    { label: 'مدخلات المستخدم', style: plain },
    ...state.steps.map((s) => ({ label: s.agent, style: 'border-sky-deep bg-sky-night text-white font-mono' })),
    ...(state.approval ? [{ label: 'موافقة بشرية', style: 'border-neon-rose bg-rose-night text-rose-light' }] : []),
    { label: 'النتيجة', style: plain },
  ];
  return (
    <ol className="flex flex-col items-center gap-1.5">
      {nodes.map((node, i) => (
        <li key={`${node.label}-${i}`} className="flex flex-col items-center gap-1.5">
          <span dir="auto" className={`min-w-[150px] rounded-[14px] border px-3.5 py-2 text-center text-[13px] ${node.style}`}>
            {node.label}
          </span>
          {i < nodes.length - 1 && (
            <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
              <path d="M7 1v15m-5-5 5 5 5-5" fill="none" className="stroke-sky" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </li>
      ))}
    </ol>
  );
}
