import { useMemo, useState } from 'react';
import type { Run, Step, TeamEdit, TeamFile, TeamMember, TeamMessage } from './api';
import { AgentBot, botStateFromRunStatus } from './AgentBot';
import ApprovalPanel from './ApprovalPanel';
import { codePoint, countHidden, diffLines, sideBySide, splitHidden, withContext, type Side, type Skip, type SplitRow } from './diffLines';
import { download, handleAt, writeToDevice } from './fileHandles';
import { usePolling } from './usePolling';
import {
  CodeBlock, ErrorMessage, FieldValue, LoadingLabel, Skeleton, StatusBadge, card, cardTitle, formatDuration, formatTime, item, linkButton,
  primaryButton, quietButton,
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

// ألوان الأعضاء بالترتيب، والقائد وردي
const MEMBER_COLORS = ['bg-sky', 'bg-sky-light', 'bg-[#9FA8FF]'];

function Avatar({ id, color }: { id: string; color: string }) {
  // team_lead ← L، و tester ← T
  const initial = id.replace(/^team_/, '').charAt(0).toUpperCase();
  return (
    <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-full text-xs font-semibold text-jet ${color}`}>
      {initial}
    </span>
  );
}

// الفريق: الأعضاء وأدوارهم (القائد سوّاها)، والمحادثة مثل الدردشة (القائد يمين والأعضاء يسار)، ومنو يشتغل هسه
function TeamChat({ messages, lead, members, maxTurns, editor, files, skippedFiles, running }: {
  messages: TeamMessage[];
  lead: string;
  members: TeamMember[];
  maxTurns: number;
  editor?: string;
  files: { name: string; chars: number }[];
  skippedFiles: number;
  running: boolean;
}) {
  const ids = members.map((m) => m.id);
  const colorOf = (id: string) => (id === lead ? 'bg-neon-rose' : MEMBER_COLORS[ids.indexOf(id) % MEMBER_COLORS.length] ?? 'bg-line-bold');
  const last = messages.at(-1);
  // إذا آخر رسالة مهمة من القائد لعضو، العضو يشتغل. وبعد done المحرر يكتب الملفات (إذا فيه ملفات).
  // غير هيج القائد يقرر (أو يسوي الأدوار بالبداية)
  const busy = !running ? null : last?.from === lead ? (last.to === 'done' ? editor ?? null : last.to) : lead;
  // كل قرار من القائد جولة، وكذلك الملاحظة على next غلط. وإذا القائد يقرر هسه، فهاي جولة جديدة
  const decisions = messages.filter((m) => m.from === lead || m.from === 'system').length;
  const turn = decisions + (busy === lead && members.length > 0 ? 1 : 0);

  function stateOf(id: string) {
    if (id === busy) return { label: id === lead ? 'القائد · يقرر هسه' : 'يشتغل هسه', style: 'text-sky-light' };
    if (id === lead) return { label: 'القائد', style: 'text-rose-light' };
    return { label: messages.some((m) => m.from === id) ? 'اشتغل' : 'ينتظر', style: 'text-ink-subtle' };
  }
  const roster = [{ id: lead, role: 'يسوي الأدوار ويقرر منو يشتغل بكل جولة' }, ...members];
  const turnAt = (index: number) => messages.slice(0, index + 1).filter((m) => m.from === lead || m.from === 'system').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[13px] text-ink-muted">
          {members.length === 0 ? (
            // ما فيه أعضاء: القائد بعده يسوي الأدوار، أو فشل بيها (الخطأ تحت)، فما بدأت أي جولة
            running ? 'القائد يسوي أدوار الفريق' : 'ما انسوت أدوار الفريق، فما بدأت أي جولة'
          ) : (
            <>
              الجولة <span className="font-display text-base text-white">{turn}</span> من <span className="font-display">{maxTurns}</span>
            </>
          )}
        </p>
        <p className="text-xs text-ink-subtle">الفريق يكتب الكود ويحلله، وما ينفّذه.</p>
      </div>

      {files.length > 0 && (
        // المحتوى نفسه بـ «المدخل (input)» تحت
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
          <span>الملفات ({files.length}):</span>
          {/* ملفين ممكن بنفس الاسم (مرفوع، ومن GitHub) */}
          {files.map((f, i) => (
            <code key={`${f.name}-${i}`} dir="ltr" title={`${f.chars.toLocaleString('ar')} حرف`} className="rounded-lg border border-line bg-raised px-2 py-0.5 font-mono text-ink-muted">
              {f.name}
            </code>
          ))}
          {skippedFiles > 0 && <span>و {skippedFiles} ملف من GitHub ما انأخذ (الحد، أو نفس اسم ملف مرفوع)</span>}
        </div>
      )}

      <ul className="flex flex-wrap gap-2.5" aria-label="الفريق">
        {roster.map(({ id, role }) => {
          const state = stateOf(id);
          return (
            <li
              key={id}
              className={`flex min-w-0 flex-[1_1_220px] items-start gap-2.5 rounded-[14px] border bg-raised px-3.5 py-2.5 ${
                id === busy ? 'border-sky ring-[3px] ring-sky/15' : 'border-line'
              }`}
            >
              <Avatar id={id} color={colorOf(id)} />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <code dir="ltr" className="font-mono text-[13px]">{id}</code>
                  <span className={`text-xs ${state.style}`}>{state.label}</span>
                </div>
                <p dir="auto" className="text-xs leading-relaxed text-ink-subtle">{role}</p>
              </div>
            </li>
          );
        })}
      </ul>

      <ol className="flex flex-col gap-2.5" aria-label="محادثة الفريق">
        {messages.map((m, i) => [
          // كل قرار من القائد (أو ملاحظة على قرار غلط) يبدأ جولة جديدة: خط برقمها
          (m.from === lead || m.from === 'system') && <TurnMarker key={`turn-${i}`} n={turnAt(i)} />,
          m.from === lead && m.to === 'done' ? (
            // آخر قرار: النتيجة النهائية، بطاقة كاملة مو فقاعة
            <li key={i} className="animate-screen rounded-2xl border border-neon-rose/45 bg-rose-night p-4 sm:p-5">
              <div className="mb-2 flex items-center gap-2">
                <Avatar id={lead} color={colorOf(lead)} />
                <span className="text-sm font-semibold text-rose-light">النتيجة</span>
                <code dir="ltr" className="font-mono text-xs text-ink-subtle">{lead}</code>
              </div>
              <BidiText text={m.text} className="text-[15px] leading-[1.9] text-ink" />
            </li>
          ) : m.from === 'system' ? (
            // ملاحظة من المنصة (مثل next غير مسموح): بالنص، مو من أحد
            <li key={i} className="animate-screen rounded-xl border border-dashed border-line-bold px-3.5 py-2 text-center text-xs text-ink-subtle">
              {m.text}
            </li>
          ) : (
            <li key={i} className={`animate-screen flex ${m.from === lead ? 'justify-start' : 'justify-end'}`}>
              <div
                className={`min-w-0 max-w-[88%] rounded-2xl border px-4 py-3 sm:max-w-[78%] ${
                  m.from === lead ? 'border-rose-line bg-rose-night' : 'border-sky-deep bg-sky-night'
                }`}
              >
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <Avatar id={m.from} color={colorOf(m.from)} />
                  <code dir="ltr" className="font-mono text-[13px]">{m.from}</code>
                  {m.from === lead && <code dir="ltr" className="font-mono text-xs text-rose-light">→ {m.to}</code>}
                </div>
                <BidiText text={m.text} className="text-sm leading-[1.8] text-ink-muted" />
              </div>
            </li>
          ),
        ])}
      </ol>

      {busy && (
        <p role="status" className="flex items-center gap-2.5 rounded-[14px] border border-dashed border-sky-deep px-4 py-3 text-[13px] text-sky-light">
          <span aria-hidden className="inline-flex gap-1">
            <span className="size-1.5 animate-pulse rounded-full bg-sky" />
            <span className="size-1.5 animate-pulse rounded-full bg-sky opacity-60" />
            <span className="size-1.5 animate-pulse rounded-full bg-sky opacity-30" />
          </span>
          <code dir="ltr" className="font-mono">{busy}</code>
          {busy === editor ? 'يكتب الملفات بعد التعديل…' : busy !== lead ? 'يشتغل على المهمة…' : members.length === 0 ? 'يسوي أدوار الفريق…' : 'يقرر الخطوة الجاية…'}
        </p>
      )}
    </div>
  );
}

// نص عربي بيه كود، سطر سطر:
// - كود: قبل أول حرف عربي فيه رمز كود، مثل "return 0; // يرجع صفر" أو "console.log('مرحبا')" أو "});".
//   من اليسار وبخط monospace. بداية القائمة مثل "1)" أو "-" مو كود
// - بيه عربي، أو ما بيه حروف أصلًا (مثل "1)" أو "---"): من اليمين. حتى "count.js صار..." تبقى من اليمين
// - إنجليزي بدون رموز كود: من اليسار، بنفس الخط
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const CODE_MARK = /[;{}()[\]=<>]/;
const LIST_START = /^\s*(\d+[.)]|[-*•])(\s|$)/;

function lineKind(line: string): 'code' | 'rtl' | 'ltr' {
  const arabicAt = line.search(ARABIC);
  const head = (arabicAt === -1 ? line : line.slice(0, arabicAt)).replace(LIST_START, '');
  // "(ملاحظة: ...)" مو كود: الرمز قبل العربي يحسب بس إذا وياه حرف إنجليزي
  if (CODE_MARK.test(head) && (arabicAt === -1 || /[A-Za-z]/.test(head))) return 'code';
  return arabicAt !== -1 || !/[A-Za-z]/.test(line) ? 'rtl' : 'ltr';
}

// text ممكن يكون null بسجلات قديمة (قبل ما يرفض الفريق task أو result فاضي)
function BidiText({ text, className }: { text: string | null; className: string }) {
  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {String(text ?? '').split('\n').map((line, i) => {
        const kind = lineKind(line);
        return kind === 'code' ? (
          <p key={i} dir="ltr" className="font-mono text-[0.9em]">{line}</p>
        ) : (
          <p key={i} dir={kind}>{line || '\u00a0'}</p>
        );
      })}
    </div>
  );
}

// الملفات اللي تغيّرت بشغل الفريق: «قبل» و«بعد» جنب بعض، وزر يكتب كل ملف على نفس الملف بالجهاز (قرار إنسان، فوردي)
function TeamEdits({ runId, edits, originals, error, hasRaw }: {
  runId: string;
  edits: TeamEdit[];
  originals: TeamFile[];
  error?: string;
  hasRaw: boolean;
}) {
  if (error) {
    const raw = hasRaw ? '، ورد المحرر كامل بـ «المخرج (output)» تحت' : '';
    return <ErrorMessage message={`ما انكتبت الملفات بعد التعديل (${error}). نتيجة الفريق فوق${raw}، والتعديل ينتسخ باليد.`} />;
  }
  if (edits.length === 0) return null;
  return (
    <section aria-label="التعديلات على الملفات" className="space-y-3">
      <div>
        <h3 className="text-[15px] font-semibold text-rose-light">التعديلات على الملفات ({edits.length})</h3>
        <p className="mt-0.5 text-xs text-ink-subtle">ما ينكتب شي على الجهاز إلا بزر الملف. بكل ملف «قبل التعديل» و«بعد التعديل»: الأحمر انحذف، والأزرق انضاف، والتظليل الأقوى هو اللي تغيّر داخل السطر.</p>
      </div>
      {edits.map((edit, i) => {
        // الأسماء ما تتكرر (السيرفر يرفض المكرر)، ورقم الملف هو اللي يجيب مقبضه
        const index = originals.findIndex((f) => f.name === edit.name);
        return <EditCard key={`${edit.name}-${i}`} runId={runId} edit={edit} index={index} original={originals[index]?.content ?? ''} />;
      })}
    </section>
  );
}

type WriteState = { kind: 'idle' | 'writing' | 'written' } | { kind: 'failed'; message: string };

function EditCard({ runId, edit, index, original }: { runId: string; edit: TeamEdit; index: number; original: string }) {
  const [state, setState] = useState<WriteState>({ kind: 'idle' });
  const handle = handleAt(runId, index);
  const lines = useMemo(() => diffLines(original, edit.content), [original, edit.content]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'del').length;
  const rows = useMemo(() => withContext(sideBySide(lines)), [lines]);
  // BOM أو حرف مخفي كان بالأصل ما ينحسب: بس اللي أضافه التعديل
  const addedHidden = countHidden(edit.content) - countHidden(original);

  async function write() {
    setState({ kind: 'writing' });
    try {
      await writeToDevice(handle!, original, edit.content);
      setState({ kind: 'written' });
    } catch (err) {
      setState({ kind: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div className="@container space-y-3 rounded-[14px] border border-neon-rose/45 bg-rose-night p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <code dir="ltr" className="font-mono text-sm text-ink">{edit.name}</code>
        <span dir="ltr" className="font-mono text-xs">
          <span className="text-sky-light">+{added}</span> <span className="text-danger">−{removed}</span>
        </span>
      </div>
      <BeforeAfter rows={rows} prose={PROSE_FILE.test(edit.name)} />
      {addedHidden > 0 && (
        <p role="alert" className="text-sm leading-6 text-danger">
          ⚠ التعديل أضاف {addedHidden} حرف ما ينشاف (معلّم بالأحمر بالعرض). ممكن يخلي الكود يبين غير ما هو، فلازم ينراجع قبل الكتابة.
        </p>
      )}
      {state.kind === 'failed' && <ErrorMessage message={state.message} />}
      <div className="flex flex-wrap items-center gap-2.5">
        {handle && state.kind === 'written' && <span role="status" className="text-sm text-sky">✓ انكتب على الملف بالجهاز</span>}
        {handle && state.kind !== 'written' && (
          <button onClick={write} disabled={state.kind === 'writing'} className={primaryButton}>
            {state.kind === 'writing' ? 'جاري الكتابة…' : 'اكتب على الملف'}
          </button>
        )}
        <button onClick={() => download(edit.name, edit.content)} className={quietButton}>نزّل الملف</button>
        {!handle && (
          <span className="text-xs leading-5 text-ink-subtle">
            الكتابة المباشرة بس لملف انختار أو انسحب من الجهاز بـ Chrome أو Edge، وبنفس الصفحة (بدون إعادة تحميل). هنا ينزل ويتبدّل باليد.
          </span>
        )}
      </div>
    </div>
  );
}

// «قبل» و«بعد»: بالعرض الواسع عمودين («قبل» يمين)، وكل سطر مقابل نسخته.
// بالضيق «قبل» فوق و«بعد» جوه. السطور اللي ما تغيّرت تنطوي
// ملف نص (مو كود): السطر العربي يمشي من اليمين، مثل المحادثة. بالكود كل السطور من اليسار مثل أي محرر
const PROSE_FILE = /\.(md|markdown|txt)$/i;

const SIDES = [
  { key: 'before', title: 'قبل التعديل' },
  { key: 'after', title: 'بعد التعديل' },
] as const;

function BeforeAfter({ rows, prose }: { rows: (SplitRow | Skip)[]; prose: boolean }) {
  const box = 'overflow-auto rounded-xl border border-line bg-jet font-mono text-xs leading-relaxed';
  return (
    <>
      <div className={`hidden max-h-[480px] @2xl:block ${box}`}>
        <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-line bg-jet font-sans text-[11px] text-ink-subtle">
          {SIDES.map(({ key, title }, k) => (
            <p key={key} className={`px-3 py-1.5 ${k > 0 ? 'border-s border-line' : ''}`}>{title}</p>
          ))}
        </div>
        {rows.map((row, i) =>
          row.kind === 'skip' ? (
            <SkipLine key={i} count={row.count} />
          ) : (
            <div key={i} className="grid grid-cols-2">
              <Cell side={row.before} changed={row.kind === 'change'} which="before" prose={prose} />
              <div className="border-s border-line">
                <Cell side={row.after} changed={row.kind === 'change'} which="after" prose={prose} />
              </div>
            </div>
          ),
        )}
      </div>
      <div className="space-y-3 @2xl:hidden">
        {SIDES.map(({ key, title }) => (
          <div key={key}>
            <p className="mb-1 text-[11px] text-ink-subtle">{title}</p>
            <div className={`max-h-[320px] py-1 ${box}`}>
              {rows.map((row, i) =>
                row.kind === 'skip' ? (
                  <SkipLine key={i} count={row.count} />
                ) : (
                  row[key] && <Cell key={i} side={row[key]} changed={row.kind === 'change'} which={key} prose={prose} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function SkipLine({ count }: { count: number }) {
  return <p className="border-y border-line/60 px-3 py-1 text-center font-sans text-ink-subtle">⋯ {count} سطر ما تغيّر</p>;
}

// سطر بجهة وحدة: رقمه، ونصه، واللي تغيّر داخله بـ <mark>. null = ما إله سطر بهالجهة (فراغ مقابل)
function Cell({ side, changed, which, prose }: { side: Side; changed: boolean; which: 'before' | 'after'; prose: boolean }) {
  if (!side) return <div aria-hidden className="h-full bg-line/25" />;
  const before = which === 'before';
  const tone = !changed ? 'text-ink-muted' : before ? 'bg-danger/10 text-danger' : 'bg-sky/10 text-sky-light';
  return (
    <div dir="ltr" className={`flex h-full ${tone}`}>
      <span aria-hidden className="w-10 shrink-0 select-none text-end text-ink-subtle">{side.no}</span>
      <p dir={prose && lineKind(side.text) === 'rtl' ? 'rtl' : 'ltr'} className="min-w-0 flex-1 whitespace-pre-wrap break-all px-3">
        {changed && <span className="sr-only">{before ? 'انحذف: ' : 'انضاف: '}</span>}
        {side.parts
          ? side.parts.map((part, k) =>
              part.changed ? (
                <mark key={k} className={`rounded-sm text-inherit ${before ? 'bg-danger/35' : 'bg-sky/35'}`}>
                  <Visible text={part.text} />
                </mark>
              ) : (
                <Visible key={k} text={part.text} />
              ),
            )
          : side.text ? <Visible text={side.text} /> : ' '}
      </p>
    </div>
  );
}

// النص، والحرف اللي ما ينشاف علامة حمرة برقمه (مثل ‹U+202E›) بدل ما ينطبع ويغيّر شكل السطر
function Visible({ text }: { text: string }) {
  return splitHidden(text).map((piece, i) =>
    piece.hidden ? (
      <span key={i} dir="ltr" title="حرف ما ينشاف" className="mx-px rounded-sm bg-danger/25 px-0.5 font-sans text-[10px] text-danger">
        ‹{codePoint(piece.text)}›
      </span>
    ) : (
      piece.text
    ),
  );
}

// بداية جولة بالمحادثة: خط رفيع ورقمها بالنص
function TurnMarker({ n }: { n: number }) {
  return (
    <li className="flex items-center gap-3 pt-1.5 text-[11px] text-ink-subtle">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <span>
        الجولة <span className="font-display">{n}</span>
      </span>
      <span aria-hidden className="h-px flex-1 bg-line" />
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
