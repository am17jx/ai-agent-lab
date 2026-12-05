import { useEffect, useState } from 'react';
import { getJson, updateWorkflow, type WorkflowDef } from './api';
import { toBuilderState, type BuiltWorkflow } from './buildWorkflow';
import WorkflowBuilder from './WorkflowBuilder';
import { ErrorMessage, LoadingLabel, ScreenTitle, Skeleton, card, field, linkButton, primaryButton, quietButton } from './ui';

type Props = { workflowId: string; onBack: () => void; onSaved: () => void };

// تعديل workflow: المستقيم ينفتح بشاشة البناء، واللي بيه شروط أو حلقات أو Handoff ينفتح كـ JSON
export default function WorkflowEdit({ workflowId, onBack, onSaved }: Props) {
  const [def, setDef] = useState<WorkflowDef | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    getJson<WorkflowDef>(`/api/workflows/${workflowId}`).then(setDef, (err: Error) => setLoadError(err.message));
  }, [workflowId]);

  if (def === null) {
    return loadError ? <ErrorMessage message={loadError} /> : (
      <div role="status">
        <LoadingLabel />
        <Skeleton className="h-96 rounded-[20px]" />
      </div>
    );
  }
  const state = toBuilderState(def as unknown as BuiltWorkflow);
  if (state) return <WorkflowBuilder initial={state} onBack={onBack} onSaved={onSaved} />;
  return <JsonEditor def={def} onBack={onBack} onSaved={onSaved} />;
}

function JsonEditor({ def, onBack, onSaved }: { def: WorkflowDef; onBack: () => void; onSaved: () => void }) {
  const [text, setText] = useState(JSON.stringify(def, null, 2));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function save() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      setErrors([`الـ JSON مو صالح: ${(err as Error).message}`]);
      return;
    }
    setSaving(true);
    setErrors([]);
    try {
      await updateWorkflow(def.id, parsed);
      onSaved();
    } catch (err) {
      setErrors((err as { errors?: string[] }).errors ?? [err instanceof Error ? err.message : String(err)]);
      setSaving(false);
    }
  }

  return (
    <>
      <div>
        <button onClick={onBack} className={`mb-2 ${linkButton}`}>→ الـ Workflows</button>
        <ScreenTitle title={`تعديل ${def.name}`}>
          هذا الـ workflow بيه شروط أو حلقات أو Handoff، فيتعدل كـ JSON. الحفظ يفحصه قبل ما يكتب الملف، والطريقة بقسم «إضافة workflow» بالـ README.
        </ScreenTitle>
      </div>
      <section className={`${card} flex flex-col gap-4`}>
        <textarea
          aria-label={`ملف workflows/${def.id}.json`}
          dir="ltr"
          rows={28}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${field} resize-y font-mono text-[13px] leading-relaxed`}
        />
        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">
            {errors.map((e) => <li key={e} dir="auto">{e}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap gap-2.5">
          <button onClick={save} disabled={saving} className={primaryButton}>{saving ? 'جاري الحفظ…' : 'احفظ الـ Workflow'}</button>
          <button onClick={onBack} className={quietButton}>إلغاء</button>
        </div>
      </section>
    </>
  );
}
