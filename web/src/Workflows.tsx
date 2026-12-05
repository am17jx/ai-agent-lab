import { useState } from 'react';
import { deleteWorkflow, type WorkflowDef, type WorkflowStepDef, type WorkflowSummary } from './api';
import { loadedOnce, usePolling } from './usePolling';
import {
  EmptyState, ErrorMessage, LoadingLabel, ScreenTitle, Skeleton, card, cardTitle, dangerButton, primaryButton, quietButton, secondaryButton,
} from './ui';

type Props = {
  workflows: WorkflowSummary[] | null;
  offline: boolean;
  onRun: (workflowId: string) => void;
  onNew: () => void;
  onEdit: (workflowId: string) => void;
  onDeleted: () => void;
};

// شاشة الـ Workflows: كل workflow وسلسلة خطواته، وأزرار التشغيل والتعديل والحذف
export default function Workflows({ workflows, offline, onRun, onNew, onEdit, onDeleted }: Props) {
  const [error, setError] = useState<string | null>(null);

  async function remove(w: WorkflowSummary) {
    if (!window.confirm(`حذف «${w.name}»؟ الملف workflows/${w.id}.json ينمسح، والتنفيذات القديمة تبقى.`)) return;
    setError(null);
    try {
      await deleteWorkflow(w.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ScreenTitle title="الـ Workflows">سلسلة Agents وأدوات وموافقات. الأسهم توضح شلون تمشي البيانات.</ScreenTitle>
        <button onClick={onNew} className={primaryButton}>+ Workflow جديد</button>
      </div>
      {error && <ErrorMessage message={error} />}
      {workflows === null
        ? !offline && (
            <div role="status">
              <LoadingLabel />
              <Skeleton className="h-48 rounded-[20px]" />
            </div>
          )
        : workflows.length === 0
          ? <EmptyState>ما فيه workflows بعد. «+ Workflow جديد» يبني واحد.</EmptyState>
          : workflows.map((w) => (
              <WorkflowCard key={w.id} summary={w} onRun={() => onRun(w.id)} onEdit={() => onEdit(w.id)} onDelete={() => remove(w)} />
            ))}
      <p className="text-[13px] text-ink-subtle">
        الشروط والحلقات والـ Handoff تنكتب بملف JSON داخل <code dir="ltr" className="font-mono text-sky">workflows/</code>، والطريقة بقسم «إضافة workflow» بالـ README.
      </p>
    </>
  );
}

function WorkflowCard({ summary, onRun, onEdit, onDelete }: {
  summary: WorkflowSummary;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  // الخطوات مو بالقائمة، فنجيب التعريف الكامل لكل workflow
  const { data: def } = usePolling<WorkflowDef>(`/api/workflows/${summary.id}`, loadedOnce);

  return (
    <section className={`${card} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className={`mb-1 ${cardTitle}`}>{summary.name}</h2>
          <p className="text-sm text-ink-subtle">{summary.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={onRun} className={secondaryButton}>▶ شغّل</button>
          <button onClick={onEdit} className={quietButton}>تعديل</button>
          <button onClick={onDelete} aria-label={`حذف ${summary.name}`} className={dangerButton}>حذف</button>
        </div>
      </div>
      {def ? <StepChain steps={def.steps} /> : <Skeleton className="h-[74px] rounded-[14px]" />}
    </section>
  );
}

// الوردي بس للموافقة (قرار إنسان)، مثل باقي الواجهة
const KIND_STYLE = {
  Agent: 'border-sky-deep bg-sky-night',
  Handoff: 'border-cerulean bg-sky-night',
  'أداة': 'border-line-bold bg-raised',
  'موافقة': 'border-neon-rose bg-rose-night',
};

type Chip = { id: string; kind: keyof typeof KIND_STYLE; label: string; note: string };

// كل خطوة: نوعها، واسمها، وملاحظة قصيرة من التعريف
function describe(steps: WorkflowStepDef[]): Chip[] {
  const position = new Map(steps.map((s, i) => [s.id, i]));
  // الخطوة اللي مخرجها يختار الـ Agent لخطوة ثانية (مثل router بـ {{steps.router.agent}})
  const choosers = new Set<string>();
  for (const s of steps) {
    const match = /\{\{\s*steps\.(\w+)\./.exec(s.agent ?? '');
    if (match) choosers.add(match[1]);
  }

  return steps.map((step, i) => {
    if (step.type === 'human_approval') return { id: step.id, kind: 'موافقة', label: step.id, note: 'قرارك' };
    if (step.type === 'tool') return { id: step.id, kind: 'أداة', label: step.tool ?? step.id, note: '' };

    // next يرجع لخطوة قبلها: حلقة مراجعة
    const targets = typeof step.next === 'string' ? [step.next] : step.next ? [step.next.then, step.next.else] : [];
    const back = targets.find((t) => t !== undefined && (position.get(t) ?? i) < i);
    const note = back ? `⟲ يرجع لـ ${back}` : step.allowed_agents?.join(' / ') ?? '';
    return { id: step.id, kind: choosers.has(step.id) ? 'Handoff' : 'Agent', label: step.id, note };
  });
}

function StepChain({ steps }: { steps: WorkflowStepDef[] }) {
  const chips = describe(steps);
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {chips.map((chip, i) => (
        <li key={chip.id} className="flex items-center gap-2">
          <div className={`min-w-[120px] rounded-[14px] border px-4 py-3 ${KIND_STYLE[chip.kind]}`}>
            <p className="mb-1 text-[11px] text-ink-subtle">{chip.kind}</p>
            <p dir="ltr" className="text-right font-mono text-sm font-semibold">{chip.label}</p>
            {chip.note && <p dir="auto" className="mt-1 text-xs text-ink-subtle">{chip.note}</p>}
          </div>
          {i < chips.length - 1 && (
            <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true" className="shrink-0">
              <path d="M25 7H3m5-5L3 7l5 5" fill="none" className="stroke-sky" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </li>
      ))}
    </ol>
  );
}
