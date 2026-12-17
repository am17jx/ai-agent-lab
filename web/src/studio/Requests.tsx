// قرارات تنتظر المستخدم: موافقة على أداة، أو سؤال، أو خطة. الأقدم ينعرض كامل، والباقي بالعدد
import { Check, ShieldAlert, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { DiffView, Output } from './Code';
import { dirOf } from './direction';
import { NOUNS, count } from './format';
import { tr } from './lang';
import { Markdown } from './Markdown';
import { Nucleus, PathText, buttons } from './parts';
import { personName } from './text';
import { askLine } from './toolText';
import type { Decision, Question, RequestCard } from './types';

type Decide = (decision: Decision) => void;
interface CardProps {
  card: RequestCard;
  busy: boolean; // قرار بالطريق
  decide: Decide;
}

export function RequestDock({ requests, onDecide }: { requests: RequestCard[]; onDecide: (card: RequestCard, decision: Decision) => Promise<unknown> }) {
  const card = requests[0];
  const [sent, setSent] = useState<string | null>(null);
  const decide: Decide = (decision) => {
    setSent(card.id);
    // إذا ما انقبل القرار، البطاقة ترجع تشتغل
    onDecide(card, decision).finally(() => setSent((id) => (id === card.id ? null : id)));
  };
  const Body = card && { permission: PermissionCard, question: QuestionCard, plan: PlanCard }[card.type];
  return (
    <div aria-live="polite">
      {card && Body && (
        <section key={card.id} aria-label={tr('ينتظر قرارك', 'Waiting for your decision')} className="animate-rise overflow-hidden rounded-[18px] border border-neon-rose/45 bg-rose-night shadow-[0_12px_40px_-12px_rgb(255_45_149/0.25)]">
          <Body card={card} busy={sent === card.id} decide={decide} />
          {requests.length > 1 && <p className="border-t border-rose-line px-4 py-2 text-xs text-rose-light">{tr('وبعده ', 'After it, ')}{count(requests.length - 1, NOUNS.decision)}{tr(' ينتظر', ' waiting')}</p>}
        </section>
      )}
    </div>
  );
}

function Header({ title, children, card }: { title: ReactNode; children?: ReactNode; card: RequestCard }) {
  const who = card.member ? personName(card.member.name) : card.from;
  return (
    <header className="flex items-start gap-3 px-4 pb-3 pt-3.5">
      <Nucleus state="waiting" size={20} className="mt-1" />
      <div className="min-w-0 flex-1">
        <h2 className="text-[14.5px] font-semibold text-white">
          {who && <><bdi className="text-rose-light">{who}</bdi> · </>}
          {title}
        </h2>
        {children && <div className="mt-0.5 min-w-0 text-[13px] text-ink-muted">{children}</div>}
      </div>
    </header>
  );
}

// رفض أو طلب تغيير: يفتح سطر للملاحظة، وينرسل بدونها هم
function NoteForm({ label, placeholder, action, required = false, busy, onSend, onBack }: {
  label: string;
  placeholder: string;
  action: string;
  required?: boolean;
  busy: boolean;
  onSend: (text: string) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!busy && (text.trim() || !required)) onSend(text.trim());
  };
  return (
    <form onSubmit={submit} className="space-y-2.5">
      <textarea
        ref={field}
        aria-label={label}
        dir={dirOf(text)}
        rows={2}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          if (e.key === 'Escape') onBack();
        }}
        className="block w-full resize-none rounded-xl border border-line-strong bg-jet px-3 py-2 text-sm leading-6 placeholder:text-ink-subtle focus:border-sky focus:outline-none"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || (required && !text.trim())} className={buttons.outline}>{action}</button>
        <button type="button" onClick={onBack} className={buttons.ghost}>{tr('رجوع', 'Back')}</button>
      </div>
    </form>
  );
}

// ---- موافقة على أداة ----
function ToolPreview({ card }: { card: RequestCard }) {
  const { kind, view } = card;
  const box = 'max-h-[min(38dvh,380px)] overflow-auto border-y border-rose-line bg-panel';
  if (kind === 'edit') return view.hunks?.length ? <div className={box}><DiffView hunks={view.hunks} path={view.path ?? ''} truncated={view.truncated} /></div> : null;
  if (kind === 'command') {
    return (
      <div className={box}>
        <pre dir="ltr" className="whitespace-pre-wrap px-4 py-3 font-mono text-[13px] leading-[1.65] text-white wrap-anywhere"><span aria-hidden className="select-none text-rose-soft">{view.shell === 'powershell' ? '> ' : '$ '}</span>{view.command}</pre>
      </div>
    );
  }
  const text = kind === 'agent' ? view.prompt : kind === 'skill' ? view.args : typeof view.input === 'string' ? view.input : '';
  return text ? <div className={box}><Output text={text} /></div> : null;
}

// «دائمًا» شنو تعني بالضبط: القواعد اللي راح تنحفظ
function AlwaysNote({ always }: { always: NonNullable<RequestCard['always']> }) {
  return (
    <div className="space-y-1 text-xs leading-relaxed text-ink-subtle">
      {always.rules.length > 0 && (
        <p>
          {tr('«دائمًا» ما يسأل مرة ثانية بهذا المشروع عن:', '“Always” stops it from asking again in this project about:')}{' '}
          {always.rules.map((r) => <bdi key={r} dir="ltr" className="code-chip me-1 inline-block max-w-full truncate align-bottom text-ink-muted">{r}</bdi>)}
        </p>
      )}
      {always.mode === 'acceptEdits' && <p>{tr('«دائمًا» تخليه يعدّل ملفات المشروع بدون سؤال بهاي المحادثة.', '“Always” lets it edit project files in this chat without asking.')}</p>}
      {always.directories.length > 0 && <p>{tr('ويوصل بهاي المحادثة لمجلد ', 'In this chat it can also reach the folder ')}<bdi dir="ltr" className="font-mono">{always.directories.join(', ')}</bdi></p>}
    </div>
  );
}

function PermissionCard({ card, busy, decide }: CardProps) {
  const [denying, setDenying] = useState(false);
  const { title, target, code } = askLine(card);
  const isPath = card.kind === 'edit' || card.kind === 'read' || card.kind === 'search';
  return (
    <>
      <Header title={title} card={card}>
        {target && (isPath ? <PathText path={target} className="text-ink" /> : <bdi dir={code ? 'ltr' : dirOf(target)} className={`wrap-anywhere ${code ? 'font-mono text-[12.5px]' : ''}`}>{target}</bdi>)}
      </Header>
      <ToolPreview card={card} />
      <div className="space-y-3 px-4 py-3.5">
        {card.view.clipped && <Warning>{tr('المحتوى طويل، والمعروض هنا أوله بس. إذا مو متأكد، ارفض واطلب منه يقسّمه.', "The content is long, and only the start is shown here. If you aren't sure, deny it and ask for smaller parts.")}</Warning>}
        {card.killsByName && <Warning>{tr('هذا الأمر يسدّ برامج بالاسم، يعني كل النسخ الشغّالة على حاسبتك، مو بس مال هذا المشروع. ممكن يسدّ سيرفراتك الثانية وهذا البرنامج نفسه. الأحسن ترفض وتطلب منه يوقف العملية برقمها.', "This command closes programs by name, which means every copy running on your computer, not just this project's. It could close your other servers and this app itself. It's better to deny it and ask to stop the process by its number.")}</Warning>}
        {card.careful && !card.killsByName && <Warning>{tr('راجعه زين قبل ما توافق: هذا ممكن ما يرجع.', 'Read this carefully before you approve: it may not be reversible.')}</Warning>}
        {card.blockedPath && <Warning>{tr('برا المسموح: ', "Outside what's allowed: ")}<bdi dir="ltr" className="font-mono">{card.blockedPath}</bdi></Warning>}
        {card.reason && <p dir={dirOf(card.reason)} className="text-xs leading-relaxed text-ink-subtle">{card.reason}</p>}
        {denying ? (
          <NoteForm label={tr('شنو يسوي بدالها', 'What it should do instead')} placeholder={tr('شنو يسوي بدالها؟ (اختياري)', 'What should it do instead? (optional)')} action={tr('ارفض', 'Deny')} busy={busy} onSend={(message) => decide({ action: 'deny', message })} onBack={() => setDenying(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => decide({ action: 'allow' })} className={card.careful ? buttons.outline : buttons.primary}><Check size={15} />{tr(' اسمح', ' Allow')}</button>
            {card.always && !card.careful && <button type="button" disabled={busy} onClick={() => decide({ action: 'allow', always: true })} className={buttons.outline}>{tr('اسمح دائمًا', 'Always allow')}</button>}
            <button type="button" disabled={busy} onClick={() => setDenying(true)} className={buttons.ghost}><X size={15} />{tr(' ارفض', ' Deny')}</button>
          </div>
        )}
        {card.always && !card.careful && !denying && <AlwaysNote always={card.always} />}
      </div>
    </>
  );
}

const Warning = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-[13px] leading-relaxed text-amber"><ShieldAlert size={15} className="mt-1 shrink-0" /><span>{children}</span></p>
);

// ---- أسئلة ----
interface Picked {
  options: string[];
  other: string;
}
const EMPTY: Picked = { options: [], other: '' };
const answerOf = ({ options, other }: Picked) => [...options, other.trim()].filter(Boolean).join(', ');

function QuestionField({ q, picked, onChange }: { q: Question; picked: Picked; onChange: (next: Picked) => void }) {
  const preview = q.options.find((o) => o.preview && picked.options.includes(o.label))?.preview;
  const toggle = (label: string) => {
    if (!q.multi) return onChange({ options: [label], other: '' });
    onChange({ ...picked, options: picked.options.includes(label) ? picked.options.filter((l) => l !== label) : [...picked.options, label] });
  };
  return (
    // سؤال إنجليزي: السؤال وخياراته كلهم من اليسار
    <fieldset dir={dirOf(q.question)} className="min-w-0 space-y-2">
      <legend className="mb-2 text-[14.5px] leading-relaxed text-ink">
        {q.question}
        {q.multi && <bdi className="text-xs text-ink-subtle">{tr(' (تكدر تختار أكثر من واحد)', ' (you can choose more than one)')}</bdi>}
      </legend>
      {q.options.map((o) => {
        const on = picked.options.includes(o.label);
        return (
          <button
            key={o.label}
            type="button"
            role={q.multi ? 'checkbox' : 'radio'}
            aria-checked={on}
            onClick={() => toggle(o.label)}
            className={`flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-start transition-colors ${on ? 'border-sky bg-sky-night' : 'border-line-strong bg-raised hover:border-line-bold'}`}
          >
            <span aria-hidden className={`mt-[5px] flex size-4 shrink-0 items-center justify-center border ${q.multi ? 'rounded-[5px]' : 'rounded-full'} ${on ? 'border-sky bg-sky text-jet' : 'border-line-bold'}`}>{on && <Check size={11} strokeWidth={3.5} />}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] text-ink">{o.label}</span>
              {o.description && <span className="mt-0.5 block text-xs leading-relaxed text-ink-subtle">{o.description}</span>}
            </span>
          </button>
        );
      })}
      {preview && <div className="max-h-64 overflow-auto rounded-xl border border-line bg-panel"><Output text={preview} /></div>}
      <input
        type="text"
        dir={dirOf(picked.other)}
        aria-label={tr(`جواب ثاني: ${q.question}`, `Another answer: ${q.question}`)}
        placeholder={tr('أو اكتب جوابك', 'Or write your answer')}
        value={picked.other}
        onChange={(e) => onChange({ options: q.multi ? picked.options : [], other: e.target.value })}
        className="w-full rounded-xl border border-line-strong bg-jet px-3.5 py-2 text-[13.5px] placeholder:text-ink-subtle focus:border-sky focus:outline-none"
      />
    </fieldset>
  );
}

function QuestionCard({ card, busy, decide }: CardProps) {
  const questions = card.view.questions ?? [];
  const [picked, setPicked] = useState<Record<number, Picked>>({});
  const answers = questions.map((_, i) => answerOf(picked[i] ?? EMPTY));
  const missing = answers.filter((a) => !a).length;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!missing && !busy) decide({ action: 'allow', answers: Object.fromEntries(questions.map((q, i) => [q.question, answers[i]])) });
  };
  return (
    <form onSubmit={submit}>
      <Header title={questions.length > 1 ? tr('يحتاج يعرف كم شي منك', 'It needs to know a few things from you') : tr('عنده سؤال', 'It has a question')} card={card} />
      <div className="max-h-[min(50dvh,520px)] space-y-6 overflow-y-auto px-4 pb-1">
        {questions.map((q, i) => <QuestionField key={q.question} q={q} picked={picked[i] ?? EMPTY} onChange={(next) => setPicked({ ...picked, [i]: next })} />)}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3.5">
        <button type="submit" disabled={busy || missing > 0} className={buttons.primary}>{tr('أرسل الجواب', 'Send answer')}</button>
        <button type="button" disabled={busy} onClick={() => decide({ action: 'deny' })} className={buttons.ghost}>{tr('تخطّى، وخليه يقرر', 'Skip, and let it decide')}</button>
      </div>
    </form>
  );
}

// ---- خطة ----
function PlanCard({ card, busy, decide }: CardProps) {
  const [changing, setChanging] = useState(false);
  return (
    <>
      <Header title={tr('الخطة جاهزة. يبدي؟', 'The plan is ready. Start?')} card={card} />
      <div className="max-h-[min(48dvh,560px)] overflow-y-auto border-y border-rose-line bg-panel px-5 py-4"><Markdown text={card.view.plan || tr('الخطة فاضية.', 'The plan is empty.')} /></div>
      <div className="px-4 py-3.5">
        {changing ? (
          <NoteForm label={tr('شنو يتغير بالخطة', 'What to change in the plan')} placeholder={tr('شنو تريد يتغير بالخطة؟', 'What do you want to change in the plan?')} action={tr('أرسل الملاحظة', 'Send note')} required busy={busy} onSend={(message) => decide({ action: 'deny', message })} onBack={() => setChanging(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => decide({ action: 'allow', mode: 'acceptEdits' })} className={buttons.primary}><Check size={15} />{tr(' وافق، وخليه يعدّل لوحده', ' Approve, and let it edit by itself')}</button>
            <button type="button" disabled={busy} onClick={() => decide({ action: 'allow', mode: 'default' })} className={buttons.outline}>{tr('وافق، ويسألني قبل كل تعديل', 'Approve, and ask me before every edit')}</button>
            <button type="button" disabled={busy} onClick={() => setChanging(true)} className={buttons.ghost}>{tr('أريد تغيير', 'I want a change')}</button>
          </div>
        )}
      </div>
    </>
  );
}
