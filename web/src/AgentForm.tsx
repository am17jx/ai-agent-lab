import { useEffect, useState, type ReactNode } from 'react';
import { createAgent, getJson, testAgent, updateAgent, type AgentConfig, type Effort } from './api';
import { AgentBot } from './AgentBot';
import {
  ErrorMessage, LoadingLabel, ScreenTitle, Section, Skeleton, TextField,
  dashedButton, field, iconButton, labelText, linkButton, primaryButton, quietButton, secondaryButton,
} from './ui';

type Props = { agentId: string | null; onBack: () => void; onSaved: () => void }; // agentId null: Agent جديد

type OutputType = 'string' | 'boolean';
interface FormOutput { name: string; type: OutputType; enumText: string; nullable: boolean }
interface Form {
  id: string;
  description: string;
  active: boolean;
  model: string; // "" = الافتراضي
  effort: Effort | ''; // "" = الافتراضي
  instructions: string;
  prompt: string;
  inputs: { name: string; required: boolean }[];
  outputs: FormOutput[];
}

const EMPTY: Form = { id: '', description: '', active: true, model: '', effort: '', instructions: '', prompt: '', inputs: [], outputs: [] };
// أسماء مختصرة يفهمها claude --model، وكل وحدة تشير لآخر نسخة من المودل
const MODELS = ['opus', 'sonnet', 'haiku', 'fable'];
// claude --effort: كل ما يعلى يفكر أكثر، ويطول ويكلّف أكثر
const EFFORTS: { value: Effort; label: string }[] = [
  { value: 'low', label: 'low (أسرع وأرخص)' },
  { value: 'medium', label: 'medium' },
  { value: 'high', label: 'high (يفكر أكثر)' },
];
const preview = 'max-h-[360px] overflow-auto whitespace-pre-wrap rounded-xl border bg-jet p-3.5 font-mono text-[11px] leading-relaxed';

// النموذج ← ملف الإعدادات. active ينكتب بس إذا false، و enum بس إذا بيه قيم
function toConfig(form: Form): AgentConfig {
  return {
    id: form.id,
    description: form.description,
    ...(form.active ? {} : { active: false }),
    ...(form.model ? { model: form.model } : {}),
    ...(form.effort ? { effort: form.effort } : {}),
    instructions: form.instructions,
    prompt: form.prompt,
    inputs: Object.fromEntries(form.inputs.map((input) => [input.name, { required: input.required }])),
    output: Object.fromEntries(
      form.outputs.map((o) => {
        const values = o.type === 'string' ? o.enumText.split(/[,،]/).map((v) => v.trim()).filter(Boolean) : [];
        return [o.name, { type: o.type, ...(values.length > 0 ? { enum: values } : {}), ...(o.nullable ? { nullable: true } : {}) }];
      })
    ),
  };
}

function toForm(config: AgentConfig): Form {
  return {
    id: config.id,
    description: config.description,
    active: config.active !== false,
    model: config.model ?? '',
    effort: config.effort ?? '',
    instructions: config.instructions,
    prompt: config.prompt,
    inputs: Object.entries(config.inputs).map(([name, spec]) => ({ name, required: spec.required })),
    outputs: Object.entries(config.output).map(([name, spec]) => ({
      name,
      type: spec.type,
      enumText: spec.enum?.join('، ') ?? '',
      nullable: spec.nullable === true,
    })),
  };
}

// إنشاء Agent أو تعديله، وتجربته، ومعاينة الملف اللي ينحفظ
export default function AgentForm({ agentId, onBack, onSaved }: Props) {
  const isNew = agentId === null;
  const [form, setForm] = useState<Form | null>(isNew ? EMPTY : null);
  const [saved, setSaved] = useState<AgentConfig | null>(null); // النسخة المحفوظة: التجربة تشغّلها
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (agentId === null) return;
    getJson<AgentConfig>(`/api/agents/${agentId}`).then(
      (config) => {
        setSaved(config);
        setForm(toForm(config));
      },
      (err: Error) => setLoadError(err.message)
    );
  }, [agentId]);

  const back = <button onClick={onBack} className={`mb-2 ${linkButton}`}>→ الـ Agents</button>;
  if (form === null) {
    return loadError ? <div>{back}<ErrorMessage message={loadError} /></div> : (
      <div role="status">
        <LoadingLabel />
        <Skeleton className="h-96 rounded-[20px]" />
      </div>
    );
  }

  const config = toConfig(form);
  const update = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const setInput = (i: number, patch: Partial<Form['inputs'][number]>) =>
    update({ inputs: form.inputs.map((row, j) => (j === i ? { ...row, ...patch } : row)) });
  const setOutput = (i: number, patch: Partial<FormOutput>) =>
    update({ outputs: form.outputs.map((row, j) => (j === i ? { ...row, ...patch } : row)) });
  const vars = form.inputs.filter((input) => input.name).map((input) => `{{inputs.${input.name}}}`);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await (isNew ? createAgent(config) : updateAgent(config));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <>
      <div>
        {back}
        <ScreenTitle title={isNew ? 'Agent جديد' : `تعديل ${agentId}`} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="الإعدادات">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
              <TextField
                label="المعرّف (id)"
                hint={isNew ? 'حروف إنجليزية صغيرة وأرقام و _' : 'ما يتغير بعد الإنشاء'}
                value={form.id}
                onChange={(id) => update({ id })}
                disabled={!isNew}
                ltr
              />
              <TextField label="الوصف" value={form.description} onChange={(description) => update({ description })} />
              <label className={`space-y-1.5 ${labelText}`}>
                <span>المودل</span>
                <select value={form.model} onChange={(e) => update({ model: e.target.value })} dir="ltr" className={`${field} font-mono`}>
                  <option value="">الافتراضي</option>
                  {[...new Set([...MODELS, form.model].filter(Boolean))].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <span className="block text-xs text-ink-subtle">الافتراضي: حسب إعدادات Claude Code</span>
              </label>
              <label className={`space-y-1.5 ${labelText}`}>
                <span>الجهد</span>
                <select value={form.effort} onChange={(e) => update({ effort: e.target.value as Form['effort'] })} dir="ltr" className={`${field} font-mono`}>
                  <option value="">الافتراضي</option>
                  {EFFORTS.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
                </select>
                <span className="block text-xs text-ink-subtle">كل ما يعلى يفكر أكثر، ويطول ويكلّف أكثر</span>
              </label>
            </div>
            <TextArea label="التعليمات (دور الـ Agent)" rows={5} value={form.instructions} onChange={(instructions) => update({ instructions })} />
            <TextArea
              label="قالب الرسالة"
              rows={4}
              value={form.prompt}
              onChange={(prompt) => update({ prompt })}
              ltr
              hint={
                <span className="block text-xs text-ink-subtle">
                  المتغيرات المتاحة:{' '}
                  {vars.length > 0 ? <code dir="ltr" className="font-mono text-sky">{vars.join('  ')}</code> : 'ما فيه مدخلات بعد'}
                </span>
              }
            />
            {!isNew && (
              <label className="flex items-start gap-2.5 text-[13px] text-ink-muted">
                <input type="checkbox" checked={form.active} onChange={(e) => update({ active: e.target.checked })} className="mt-1 size-4 accent-cerulean" />
                <span>
                  مفعّل
                  <span className="block text-xs text-ink-subtle">المعطّل ما يطلع بشاشة بناء الـ workflow، والـ workflows اللي تستخدمه تبقى تشتغل.</span>
                </span>
              </label>
            )}
          </Section>

          <Section title="المدخلات" note="كل مدخل متغير بقالب الرسالة. الاختياري يقدر الـ workflow يخليه «بدون».">
            {form.inputs.map((input, i) => (
              <div key={i} className="flex flex-wrap items-end gap-3 rounded-[14px] border border-line bg-raised px-4 py-3.5">
                <TextField label="الاسم" value={input.name} onChange={(name) => setInput(i, { name })} ltr small />
                <label className="flex items-center gap-2 py-3 text-[13px] text-ink-muted">
                  <input type="checkbox" checked={input.required} onChange={(e) => setInput(i, { required: e.target.checked })} className="size-4 accent-cerulean" />
                  مطلوب
                </label>
                <button
                  onClick={() => update({ inputs: form.inputs.filter((_, j) => j !== i) })}
                  aria-label={`احذف المدخل ${input.name}`}
                  className={`${iconButton} mb-0.5 text-danger`}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              onClick={() => update({ inputs: [...form.inputs, { name: '', required: true }] })}
              className={`self-start border-line-bold text-ink-subtle hover:text-ink ${dashedButton}`}
            >
              + مدخل
            </button>
          </Section>

          <Section title="حقول المخرجات" note="الـ Agent يرجع JSON بهالحقول، والمنصة تتحقق منها قبل ما تكمل.">
            {form.outputs.map((o, i) => (
              <div key={i} className="flex flex-wrap items-end gap-3 rounded-[14px] border border-line bg-raised px-4 py-3.5">
                <TextField label="الاسم" value={o.name} onChange={(name) => setOutput(i, { name })} ltr small />
                <label className={`space-y-1.5 ${labelText}`}>
                  <span>النوع</span>
                  <select value={o.type} onChange={(e) => setOutput(i, { type: e.target.value as OutputType })} className={field}>
                    <option value="string">string</option>
                    <option value="boolean">boolean</option>
                  </select>
                </label>
                {o.type === 'string' && (
                  <TextField label="enum (اختياري، بفاصلة)" value={o.enumText} onChange={(enumText) => setOutput(i, { enumText })} small />
                )}
                <label className="flex items-center gap-2 py-3 text-[13px] text-ink-muted">
                  <input type="checkbox" checked={o.nullable} onChange={(e) => setOutput(i, { nullable: e.target.checked })} className="size-4 accent-cerulean" />
                  nullable
                </label>
                <button
                  onClick={() => update({ outputs: form.outputs.filter((_, j) => j !== i) })}
                  aria-label={`احذف الحقل ${o.name}`}
                  className={`${iconButton} mb-0.5 text-danger`}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              onClick={() => update({ outputs: [...form.outputs, { name: '', type: 'string', enumText: '', nullable: false }] })}
              className={`self-start border-line-bold text-ink-subtle hover:text-ink ${dashedButton}`}
            >
              + حقل
            </button>
          </Section>

          {error && <ErrorMessage message={error} />}
          <div className="flex flex-wrap gap-2.5">
            <button onClick={save} disabled={saving} className={primaryButton}>
              {saving ? 'جاري الحفظ…' : 'احفظ الـ Agent'}
            </button>
            <button onClick={onBack} className={quietButton}>إلغاء</button>
          </div>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-8">
          <Section title="جرّب الـ Agent" note={saved ? 'يشغّل آخر نسخة محفوظة، والنتيجة ما تنحفظ بالتنفيذات.' : undefined}>
            {saved ? <AgentTest config={saved} /> : <p className="text-sm text-ink-subtle">التجربة تشتغل بعد الحفظ.</p>}
          </Section>
          <Section title="الملف اللي راح ينحفظ">
            <pre dir="ltr" className={`${preview} border-line text-ink-muted`}>{JSON.stringify(config, null, 2)}</pre>
          </Section>
        </aside>
      </div>
    </>
  );
}

function TextArea({ label, hint, value, onChange, rows, ltr = false }: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  rows: number;
  ltr?: boolean; // قالب الرسالة: وسوم وإنجليزي
}) {
  return (
    <label className={`block space-y-1.5 ${labelText}`}>
      <span>{label}</span>
      <textarea
        rows={rows}
        dir={ltr ? 'ltr' : 'auto'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} resize-y ${ltr ? 'font-mono' : ''}`}
      />
      {hint}
    </label>
  );
}

// حقل لكل مدخل، وزر يشغّل الـ Agent لوحده. وقت الانتظار النواة تفكر
function AgentTest({ config }: { config: AgentConfig }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setOutput(null);
    setError(null);
    try {
      setOutput((await testAgent(config.id, values)).output);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      {Object.entries(config.inputs).map(([name, spec]) => (
        <label key={name} className={`block space-y-1.5 ${labelText}`}>
          <span>
            <code dir="ltr" className="font-mono">{name}</code>
            {!spec.required && ' (اختياري)'}
          </span>
          <textarea
            rows={3}
            dir="auto"
            value={values[name] ?? ''}
            onChange={(e) => setValues({ ...values, [name]: e.target.value })}
            className={`${field} resize-y`}
          />
        </label>
      ))}
      <button onClick={run} disabled={running} className={secondaryButton}>▶ شغّل التجربة</button>
      {running && (
        <div role="status" className="flex flex-col items-center gap-2 text-sm text-ink-subtle">
          <AgentBot state="thinking" size={72} />
          الـ Agent يفكر…
        </div>
      )}
      {error && <ErrorMessage message={error} />}
      {output && <pre dir="ltr" className={`${preview} border-sky-deep text-sky-light`}>{JSON.stringify(output, null, 2)}</pre>}
    </>
  );
}
