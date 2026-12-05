import { useState, type FormEvent } from 'react';
import { createRun, type InputSpec, type WorkflowSummary } from './api';
import { EmptyState, ErrorMessage, LoadingLabel, ScreenTitle, Skeleton, card, choice, field, labelText, primaryButton } from './ui';

type Props = {
  workflows: WorkflowSummary[] | null;
  offline: boolean;
  selectedId: string | null;
  onSelect: (workflowId: string) => void;
  onCreated: (runId: string) => void;
};

// تشغيل جديد: اختيار workflow، وتحته حقوله
export default function NewRun({ workflows, offline, selectedId, onSelect, onCreated }: Props) {
  const workflow = workflows?.find((w) => w.id === selectedId) ?? workflows?.[0];

  return (
    <>
      <ScreenTitle title="تشغيل جديد">اختار workflow، والحقول تتغير حسب مدخلاته.</ScreenTitle>

      {!workflows ? (
        // خطأ السيرفر ينعرض مرة وحدة، فوق الشاشة
        !offline && (
          <div role="status" className="space-y-5">
            <LoadingLabel />
            <Skeleton className="h-11 w-72 rounded-xl" />
            <Skeleton className="h-64 rounded-[20px]" />
          </div>
        )
      ) : !workflow ? (
        // كل الـ workflows انحذفت
        <EmptyState>ما فيه workflows بعد. الجديد ينبني من شاشة «الـ Workflows».</EmptyState>
      ) : (
        <>
          {/* نفس شكل القائمة الجانبية: الأزرار داخل إطار واحد، والمختار أزرق */}
          <div role="group" aria-label="الـ workflow" className="flex w-fit max-w-full flex-wrap gap-1 rounded-[14px] border border-line bg-card p-1">
            {workflows.map((w) => {
              const on = w.id === workflow.id;
              return (
                <button
                  key={w.id}
                  onClick={() => onSelect(w.id)}
                  aria-pressed={on}
                  className={choice(on)}
                >
                  {w.name}
                </button>
              );
            })}
          </div>
          <p className="text-sm text-ink-subtle">{workflow.description}</p>
          {/* key: تغيير الـ workflow يبدأ الحقول من جديد */}
          <RunFields key={workflow.id} workflow={workflow} onCreated={onCreated} />
        </>
      )}
    </>
  );
}

// الحقول تنبني من inputs الـ workflow
function RunFields({ workflow, onCreated }: { workflow: WorkflowSummary; onCreated: (runId: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fields = Object.entries(workflow.inputs);
  const missingRequired = fields.some(([key, spec]) => spec.required && !(values[key] ?? '').trim());

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      // الحقول الفاضية ما تنرسل (المطلوب منها يمنع الإرسال أصلًا)
      const inputs = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ''));
      const { runId } = await createRun(workflow.id, inputs);
      onCreated(runId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${card} flex flex-col gap-4`}>
      {fields.map(([key, spec]) => (
        <InputField
          key={key}
          id={`input-${key}`}
          spec={spec}
          value={values[key] ?? ''}
          onChange={(value) => setValues((prev) => ({ ...prev, [key]: value }))}
        />
      ))}
      <p className="text-xs text-rose-light">لا تلصقوا مفاتيح أو كلمات سر: النص يروح لـ Claude وينحفظ بـ runs/.</p>
      {error && <ErrorMessage message={error} />}
      <button type="submit" disabled={sending || missingRequired} className={`self-start ${primaryButton}`}>
        {sending ? 'جاري الإرسال…' : '▶ شغّل'}
      </button>
    </form>
  );
}

function InputField({ id, spec, value, onChange }: {
  id: string;
  spec: InputSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelText}>
        {spec.label}
        {!spec.required && <span className="text-ink-subtle"> (اختياري)</span>}
      </label>
      {spec.type === 'select' ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={field}>
          <option value="">—</option>
          {spec.options?.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      ) : spec.type === 'textarea' ? (
        // dir="auto": الكود ورسائل الخطأ تنكتب من اليسار
        <textarea id={id} dir="auto" rows={4} value={value} onChange={(e) => onChange(e.target.value)} className={`${field} resize-y`} />
      ) : (
        <input id={id} dir="auto" type="text" value={value} onChange={(e) => onChange(e.target.value)} className={field} />
      )}
    </div>
  );
}
