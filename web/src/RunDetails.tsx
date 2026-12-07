import type { Run, Step, TeamEdit, TeamFile } from './api';
import { AgentBot, botStateFromRunStatus } from './AgentBot';
import ApprovalPanel from './ApprovalPanel';
import TeamEdits from './FileEdits';
import TeamChat from './TeamChat';
import { usePolling } from './usePolling';
import {
  CodeBlock, ErrorMessage, FieldValue, LoadingLabel, Skeleton, StatusBadge, card, cardTitle, formatDuration, formatTime, item, linkButton,
} from './ui';

// waiting_approval مو نهاية: ممكن ينقرر من decide.js، فنكمل التحديث
const isFinished = (run: Run) => ['completed', 'rejected', 'failed'].includes(run.status);

// مدخلات التشغيل بترتيب inputs الـ workflow، وكل واحد باسمه (label)
function inputRows(run: Run) {
  const specs = run.definition?.inputs ?? {};
  const keys = Object.keys(run.definition?.inputs ?? run.input);
  return keys
    .filter((key) => run.input[key] !== undefined && run.input[key] !== null)
    .map((key) => ({ key, label: specs[key]?.label ?? key, value: run.input[key] }));
}

const STEP_KIND: Record<string, string> = { agent: 'Agent', tool: 'أداة', human_approval: 'موافقة بشرية' };

// نوع الخطوة من نسخة التعريف المحفوظة مع التنفيذ
function kindOf(run: Run, step: Step) {
  const def = run.definition?.steps?.find((s) => s.id === step.name);
  return def ? STEP_KIND[def.type ?? 'agent'] : '';
}

// شاشة التفاصيل: تتحدث كل 3 ثواني لحد ما ينتهي التنفيذ
export default function RunDetails({ runId, onBack }: { runId: string; onBack: () => void }) {
  const { data: run, error, reload } = usePolling<Run>(`/api/runs/${runId}`, isFinished);
  const [first, ...rest] = run ? inputRows(run) : [];

  return (
    <>
      <button onClick={onBack} className={linkButton}>→ رجوع</button>
      {error && <ErrorMessage message={error} />}

      {run === null ? (
        !error && <DetailsSkeleton />
      ) : (
        <>
          <section className={`${card} flex flex-wrap items-center gap-6`}>
            {/* النواة تعكس حالة التنفيذ: تشتغل، تنتظر، خلصت، أو فشل */}
            <AgentBot state={botStateFromRunStatus(run.status)} size={120} />
            <div className="min-w-0 flex-[1_1_300px] space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={run.status} />
                <span className="text-[13px] text-ink-subtle">
                  <bdi>{run.workflow}</bdi> · <code dir="ltr" className="font-mono">{run.id.slice(0, 8)}</code> · {formatTime(run.startedAt)}
                </span>
              </div>
              {first && (
                <h1 dir="auto" className="whitespace-pre-wrap break-words text-[22px] font-semibold leading-[1.6]">
                  {String(first.value)}
                </h1>
              )}
              {rest.length > 0 && (
                <dl className="space-y-3">
                  {rest.map(({ key, label, value }) => (
                    <div key={key} className="space-y-0.5">
                      <dt className="text-xs text-ink-subtle">{label}</dt>
                      <dd><FieldValue name={key} value={value} /></dd>
                    </div>
                  ))}
                </dl>
              )}
              {run.error && <ErrorMessage message={run.error} />}
            </div>
          </section>

          {run.status === 'waiting_approval' && run.pendingApproval && (
            // key بالبصمة: إذا وصل التنفيذ لموافقة ثانية، البطاقة تبدأ من جديد
            <ApprovalPanel key={run.pendingApproval.hash} runId={run.id} approval={run.pendingApproval} onDecided={reload} />
          )}

          <section className={card}>
            <h2 className={`mb-4 ${cardTitle}`}>الخطوات</h2>
            {run.steps.length === 0 ? (
              <p className="text-sm text-ink-subtle">لم تبدأ أي خطوة بعد.</p>
            ) : (
              <ol className="flex flex-col gap-2.5">
                {run.steps.map((step, i) => (
                  <StepItem
                    key={i}
                    runId={run.id}
                    step={step}
                    kind={step.lead ? 'فريق' : kindOf(run, step)}
                    // خطوة الموافقة تبقى running لحد القرار
                    waitingApproval={run.status === 'waiting_approval' && step.status === 'running'}
                  />
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </>
  );
}

function DetailsSkeleton() {
  return (
    <div role="status" className="space-y-5">
      <LoadingLabel />
      <div className={`${card} flex items-center gap-6`}>
        <Skeleton className="size-[120px] shrink-0 rounded-full" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-6 w-32 rounded-full" />
          <Skeleton className="h-6 w-3/4 rounded-md" />
        </div>
      </div>
      <div className="space-y-2.5">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-[14px]" />)}
      </div>
    </div>
  );
}

function StepItem({ runId, step, kind, waitingApproval }: { runId: string; step: Step; kind: string; waitingApproval: boolean }) {
  const runningNow = step.status === 'running' && !waitingApproval;
  const frame = waitingApproval ? 'border-neon-rose' : runningNow ? 'border-cerulean animate-border-pulse' : 'border-line';
  const dot = waitingApproval
    ? 'bg-neon-rose ring-4 ring-neon-rose/20'
    : runningNow
      ? 'animate-pulse bg-sky-light ring-4 ring-sky/10'
      : step.status === 'failed'
        ? 'bg-danger ring-4 ring-danger/15'
        : 'bg-sky ring-4 ring-sky/10';

  // الخطوة تدخل بحركة (على الـ li)، والبطاقة الداخلية بيها نبض الحدود، حتى ما يتعارضون
  return (
    <li className="animate-screen">
      <div className={`${item} space-y-3 ${frame}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className={`size-2.5 rounded-full ${dot}`} />
            <code dir="ltr" className="font-mono text-sm">{step.name}</code>
            {kind && <span className="text-xs text-ink-subtle">{kind}</span>}
          </div>
          <div className="flex items-center gap-2.5">
            <StatusBadge status={waitingApproval ? 'waiting_approval' : step.status} />
            <span className="text-xs text-ink-subtle">{formatDuration(step.startedAt, step.finishedAt)}</span>
          </div>
        </div>

        {step.lead && step.conversation && (
          <TeamChat
            messages={step.conversation}
            lead={step.lead}
            members={step.members ?? []}
            maxTurns={step.maxTurns ?? 0}
            editor={step.editor}
            files={step.files ?? []}
            skippedFiles={step.skippedFiles ?? 0}
            running={runningNow}
          />
        )}
        {step.lead && step.status === 'succeeded' && (
          <TeamEdits
            runId={runId}
            edits={(step.output as { edits?: TeamEdit[] } | null)?.edits ?? []}
            error={(step.output as { editsError?: string } | null)?.editsError}
            hasRaw={Boolean((step.output as { editsRaw?: string } | null)?.editsRaw)}
            originals={(step.input as { files?: TeamFile[] } | null)?.files ?? []}
          />
        )}
        {step.name === 'router' && <RouterChoice output={step.output} />}
        <CodeResult output={step.output} />
        {step.error && <ErrorMessage message={step.error} />}

        <JsonDetails title="المدخل (input)" value={step.input} />
        {step.status !== 'running' && <JsonDetails title="المخرج (output)" value={step.output} />}
      </div>
    </li>
  );
}

// مخرج الـ router: { agent, reason }
function RouterChoice({ output }: { output: unknown }) {
  const choice = output as { agent?: string; reason?: string } | null;
  if (!choice?.agent) return null;
  return (
    <div className="space-y-1 rounded-xl border border-sky-deep bg-sky-night p-3 text-[13px] text-ink-muted">
      <p>
        الـ Agent المختار: <span dir="ltr" className="font-mono text-sky">{choice.agent}</span>
      </p>
      <p>السبب: <span className="text-ink">{choice.reason || '—'}</span></p>
    </div>
  );
}

// مخرج فيه code (مثل الـ developer): الكود بخط monospace ومن اليسار لليمين، وتحته الشرح
function CodeResult({ output }: { output: unknown }) {
  const result = output as { code?: unknown; explanation?: unknown } | null;
  if (typeof result?.code !== 'string') return null;
  return (
    <div className="space-y-3">
      <CodeBlock code={result.code} />
      {typeof result.explanation === 'string' && (
        <p dir="auto" className="whitespace-pre-wrap text-[13px] leading-7 text-ink-muted">{result.explanation}</p>
      )}
    </div>
  );
}

// <details> يحفظ حالة الفتح بنفسه، فما تنطوي مع كل تحديث
function JsonDetails({ title, value }: { title: string; value: unknown }) {
  return (
    <details>
      <summary className="cursor-pointer text-[13px] text-ink-subtle transition-colors hover:text-sky">{title}</summary>
      <pre dir="ltr" className="mt-2 whitespace-pre-wrap break-words rounded-xl border border-line bg-jet p-3 font-mono text-xs leading-relaxed text-ink-muted">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}
