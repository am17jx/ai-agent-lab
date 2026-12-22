// مشاكل المشروع بمكان واحد: من الفحوصات، ومن وقت التشغيل، ومن اللي يلاحظه الـ Agent، ومنك. من هنا تنحل أو تنترك
import {
  BadgeCheck, Check, ChevronDown, CircleAlert, CircleDot, EyeOff, OctagonAlert, Plus, RotateCcw, Sparkles, Trash2, TriangleAlert, UsersRound, X, type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { useFiles } from './files';
import { NOUNS, ago, count, fullTime } from './format';
import { filterOf, followTo, inStatus, isOpen, issuesOf, kindsOf, type StatusFilter } from './issueList';
import { tr } from './lang';
import { useApp } from './live';
import { Markdown } from './Markdown';
import { Dialog, IconButton, Nucleus, PathText, Segmented, Switch, attempt, buttons, textInput, useNow } from './parts';
import { useQuery } from './query';
import { formatRoute, go } from './route';
import { Blank, Problem, SectionPage, Waiting } from './Section';
import { ISSUE_STATUS, KINDS, SEVERITIES, VERIFY_NAME, sourceText } from './text';
import type { Catalog, Issue, IssueKind, IssueList, Project, Severity, Verified } from './types';
import { MAX_FIX, useFix } from './useFix';
import { useTrusted } from './useTrusted';

const SEVERITY: Record<Severity, { icon: LucideIcon; color: string }> = {
  critical: { icon: OctagonAlert, color: 'text-danger' },
  high: { icon: TriangleAlert, color: 'text-danger' },
  medium: { icon: CircleAlert, color: 'text-amber' },
  low: { icon: CircleDot, color: 'text-ink-subtle' },
};

export function SeverityMark({ severity }: { severity: Severity }) {
  const { icon: Icon, color } = SEVERITY[severity];
  return <span title={SEVERITIES[severity]} className={`flex shrink-0 ${color}`}><Icon size={16} aria-hidden /><span className="sr-only">{SEVERITIES[severity]}</span></span>;
}

type Changes = Parameters<typeof api.updateIssue>[2];
const STATUSES = [['open', tr('مفتوحة', 'Open')], ['resolved', tr('انحلت', 'Resolved')], ['ignored', tr('متروكة', 'Dismissed')]] as const;
const checkingRoute = (pid: string, run: string) => ({ page: 'project', pid, section: 'checks', item: run }) as const;
const chip = (on: boolean) => `flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] transition-colors ${on ? 'border-cerulean bg-cerulean/20 text-white' : 'border-line-strong text-ink-subtle hover:border-line-bold hover:text-ink'}`;

export function IssuesView({ project, item }: { project: Project; item?: string }) {
  const pid = project.id;
  const now = useNow();
  const { data, error } = useQuery<IssueList>(urls.issues(pid));
  const catalog = useQuery<Catalog>(urls.catalog).data;
  const { fix, busy } = useFix(project);
  const trusted = useTrusted(project);
  const chats = useApp()?.chats;
  const list = data?.issues;
  const asked = list?.find((i) => String(i.id) === item);
  const [status, setStatus] = useState<StatusFilter>('open');
  const [kind, setKind] = useState<IssueKind | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [adding, setAdding] = useState(false);

  // رابط لمشكلة معيّنة: نفتحها بالقائمة اللي هي بيها. مرة وحدة، حتى ما نرجّع المستخدم إلها كل ما تتحدث القائمة
  const askedId = asked?.id;
  const latest = useRef(asked);
  latest.current = asked;
  useEffect(() => {
    const issue = latest.current;
    if (askedId === undefined || !issue) return;
    setStatus(filterOf(issue));
    setKind(null);
    setOpen(askedId);
  }, [askedId]);

  // اللي يتحقق من مشكلة يبقى يشوفها: تنتقل وياه من قائمة لقائمة لحد ما تطلع النتيجة
  const current = list?.find((i) => i.id === open);
  const before = useRef(current);
  useEffect(() => {
    const to = followTo(before.current, current, status);
    before.current = current;
    if (to) setStatus(to);
  }, [current, status]);

  const shown = useMemo(() => issuesOf(list ?? [], status, kind), [list, status, kind]);
  const kinds = useMemo(() => kindsOf(list ?? [], status), [list, status]);
  const total = (s: StatusFilter) => list?.filter((i) => inStatus(i, s)).length ?? 0;
  const ready = shown.filter((i) => i.status === 'open');
  const chosen = ready.filter((i) => picked.has(i.id)).map((i) => i.id);
  const tooMany = chosen.length > MAX_FIX;
  const checkName = (id: string) => catalog?.checks.find((c) => c.id === id)?.name ?? (id === 'verify' ? VERIFY_NAME : id);
  const choose = (ids: number[], on: boolean) => setPicked((old) => {
    const next = new Set(old);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    return next;
  });
  const change = (id: number, changes: Changes) => attempt(api.updateIssue(pid, id, changes));
  // التحقق محادثة، ونروح إلها مثل التصليح. مشكلة طلعت من أمر: ينعاد الأمر، ونتيجته تطلع هنا
  const verify = async (id: number) => {
    const issue = await trusted(() => api.verifyIssue(pid, id));
    if (issue?.checking) go(checkingRoute(pid, issue.checking));
  };
  const ignoreAll = async () => {
    await Promise.all(chosen.map((id) => change(id, { status: 'ignored' })));
    setPicked(new Set());
  };

  return (
    <SectionPage
      icon={CircleAlert}
      title={tr('المشاكل', 'Issues')}
      note={tr('كل شي يحتاج انتباه بهذا المشروع: اللي لكته الفحوصات، والأخطاء اللي صارت وقت التشغيل، واللي لاحظه الـ Agent وهو يشتغل.', 'Everything in this project that needs attention: what the checks found, errors that came up while running, and what the agent noticed as it worked.')}
      actions={<button type="button" onClick={() => setAdding(true)} className={buttons.outline}><Plus size={15} />{tr(' سجّل مشكلة', ' Add issue')}</button>}
      footer={chosen.length > 0 && (
        <div role="region" aria-label={tr('المشاكل المحددة', 'Selected issues')} className="border-t border-line-strong bg-panel">
          <div className="mx-auto flex max-w-[980px] animate-rise flex-wrap items-center gap-2 px-5 py-3">
            <span className="me-auto text-[13px] text-ink">{count(chosen.length, NOUNS.issue)}{tooMany && <span className="text-amber">{tr(' · لحد ', ' · up to ')}{MAX_FIX}{tr(' بالمرة', ' at a time')}</span>}</span>
            <button type="button" disabled={busy || tooMany} onClick={() => fix(chosen, 'chat')} className={buttons.primary}><Sparkles size={15} />{tr(' صلّحها', ' Fix')}</button>
            <button type="button" disabled={busy || tooMany} onClick={() => fix(chosen, 'team')} className={buttons.outline}><UsersRound size={15} />{tr(' صلّحها بفريق', ' Fix with a team')}</button>
            <button type="button" disabled={busy} onClick={ignoreAll} className={buttons.ghost}><EyeOff size={15} />{tr(' اتركها', ' Dismiss')}</button>
            <IconButton label={tr('الغي التحديد', 'Clear selection')} onClick={() => setPicked(new Set())}><X size={16} /></IconButton>
          </div>
        </div>
      )}
    >
      {!list && (error ? <Problem error={error} /> : <Waiting />)}
      {list && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Segmented
            label={tr('الحالة', 'Status')}
            value={status}
            onChange={(s) => { setStatus(s); setKind(null); }}
            options={STATUSES.map(([value, text]) => ({ value, label: <>{text} <span className="tabular-nums text-ink-subtle">{total(value)}</span></> }))}
          />
          {kinds.length > 1 && (
            <div role="group" aria-label={tr('النوع', 'Type')} className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={!kind} onClick={() => setKind(null)} className={chip(!kind)}>{tr('الكل', 'All')}</button>
              {kinds.map(([k, n]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)} className={chip(kind === k)}>{KINDS[k]} <span className="tabular-nums opacity-70">{n}</span></button>)}
            </div>
          )}
        </div>
      )}
      {data && data.issues.length > 0 && (
        <Switch checked={data.options.verify} onChange={(on) => attempt(api.setVerify(pid, on))} note={tr('لما الـ Agent يقول انحلت، ينعاد نفس الأمر أو الفحص اللي لكاها، وما تنسد إلا إذا نجح. إعادة الأمر بدون سؤال، وإعادة الفحص جلسة Claude صغيرة تقرا بس.', 'When the agent says an issue is resolved, the command or check that found it runs again, and the issue closes only if that passes. Commands run again without asking. A check runs again as a small read-only Claude session.')}>{tr('تأكد من كل تصليح قبل ما تنسد المشكلة', 'Verify every fix before closing the issue')}</Switch>
      )}
      {shown.length > 0 && (
        <div>
          {ready.length > 1 && (
            <label className="mb-2 flex w-fit cursor-pointer items-center gap-3 ps-4 text-xs text-ink-subtle hover:text-ink">
              <input type="checkbox" checked={chosen.length === ready.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < ready.length; }} onChange={(e) => choose(ready.map((i) => i.id), e.target.checked)} className="size-4 accent-cerulean" />{tr(' حدد الكل', ' Select all')}
            </label>
          )}
          <ul className="overflow-hidden rounded-[18px] surface">
            {shown.map((issue) => (
              <Row
                key={issue.id}
                pid={pid}
                issue={issue}
                now={now}
                open={open === issue.id}
                reveal={askedId === issue.id}
                picked={picked.has(issue.id)}
                busy={busy}
                waiting={!!issue.checking && !!chats?.some((c) => c.id === issue.checking && c.waiting > 0)}
                source={sourceText(issue.source, checkName)}
                onToggle={() => setOpen(open === issue.id ? null : issue.id)}
                onPick={(on) => choose([issue.id], on)}
                onFix={() => fix([issue.id])}
                onVerify={() => verify(issue.id)}
                onChange={(changes) => change(issue.id, changes)}
                onRemove={() => attempt(api.removeIssue(pid, issue.id))}
              />
            ))}
          </ul>
        </div>
      )}
      {list && !shown.length && (status === 'open' ? (
        <Blank icon={Check} title={tr('ما في مشاكل مفتوحة', 'No open issues')}>
          {total('resolved') + total('ignored') > 0 ? tr('كل اللي انسجل انحل أو انترك.', 'Everything on the list is resolved or dismissed.') : tr('شغّل فحص، أو شغّل المشروع من هنا، وأي مشكلة تطلع تنزل بهاي القائمة لوحدها.', 'Run a check, or run the project from here, and any issue that comes up lands on this list by itself.')}
          <span className="mt-4 flex flex-wrap justify-center gap-2">
            <a href={formatRoute({ page: 'project', pid, section: 'checks' })} className={`${buttons.solid} hover:bg-cerulean/40`}>{tr('الفحوصات', 'Checks')}</a>
            <a href={formatRoute({ page: 'project', pid, section: 'run' })} className={`${buttons.outline} hover:bg-raised`}>{tr('التشغيل', 'Run')}</a>
          </span>
        </Blank>
      ) : <Blank icon={CircleAlert} title={status === 'resolved' ? tr('بعد ما انحلت ولا مشكلة', 'Nothing resolved yet') : tr('ما تركت ولا مشكلة', "You haven't dismissed any issues")} />)}
      {adding && <AddIssue pid={pid} onClose={() => setAdding(false)} />}
    </SectionPage>
  );
}

function Row({ pid, issue, now, open, reveal, picked, busy, waiting, source, onToggle, onPick, onFix, onVerify, onChange, onRemove }: {
  pid: string;
  issue: Issue;
  now: number;
  open: boolean;
  reveal: boolean;
  picked: boolean;
  busy: boolean;
  waiting: boolean; // محادثة التحقق واقفة تنتظر موافقة
  source: string;
  onToggle: () => void;
  onPick: (on: boolean) => void;
  onFix: () => void;
  onVerify: () => void;
  onChange: (changes: Changes) => void;
  onRemove: () => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const body = useId();
  useEffect(() => { if (reveal) row.current?.scrollIntoView({ block: 'center' }); }, [reveal]);
  const fixing = issue.status === 'fixing';
  const verifying = issue.status === 'verifying';
  return (
    <li ref={row} className="border-t border-line first:border-t-0">
      <div className={`flex items-start gap-3 ps-4 transition-colors ${open ? 'bg-card' : 'hover:bg-raised/60'}`}>
        {issue.status === 'open' && <input type="checkbox" aria-label={tr(`حدد: ${issue.title}`, `Select: ${issue.title}`)} checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-4 size-4 shrink-0 accent-cerulean" />}
        {(fixing || verifying) && <span className="mt-[15px]"><Nucleus state={waiting ? 'waiting' : 'running'} size={17} /></span>}
        <button type="button" aria-expanded={open} aria-controls={body} onClick={onToggle} className="flex min-w-0 flex-1 items-start gap-3 py-3 pe-4 text-start">
          <span className="mt-1"><SeverityMark severity={issue.severity} /></span>
          <span className="min-w-0 flex-1">
            <span dir={dirOf(issue.title)} className={`text-page text-[14px] leading-6 text-ink wrap-anywhere ${open ? 'block' : 'line-clamp-2'}`}>{issue.title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs leading-5 text-ink-subtle">
              <span className="text-ink-muted">{KINDS[issue.kind]}</span>
              <span>{source}</span>
              {issue.file && <bdi dir="ltr" className="max-w-full truncate font-mono text-[11.5px]">{issue.file}{issue.line ? `:${issue.line}` : ''}</bdi>}
              {issue.count > 1 && <span className="text-amber">{tr('تكررت ', 'Happened ')}{issue.count}{tr(' مرة', ' times')}</span>}
              {issue.reopened && isOpen(issue) && <span className="text-amber">{tr('رجعت بعد ما انحلت', 'Came back after it was resolved')}</span>}
              {(fixing || verifying) && <span className={waiting ? 'text-rose-light' : 'text-sky'}>{waiting ? tr('التحقق ينتظر موافقتك', 'Verification is waiting for your approval') : ISSUE_STATUS[issue.status]}</span>}
              {issue.verified && !verifying && <span className={issue.verified.ok ? 'text-sky' : 'text-amber'}>{issue.verified.ok ? tr('متأكدين منها', 'Confirmed') : tr('التصليح ما نجح بالتحقق', "The fix didn't pass verification")}</span>}
            </span>
          </span>
          <time title={fullTime(issue.lastAt)} className="mt-1 shrink-0 text-[11.5px] text-ink-subtle">{ago(issue.lastAt, now)}</time>
          <ChevronDown size={15} aria-hidden className={`mt-1 shrink-0 text-ink-subtle transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && <div id={body} className="space-y-4 border-t border-line bg-card px-4 pb-4 pt-3.5"><Details {...{ pid, issue, busy, waiting, onFix, onVerify, onChange, onRemove }} /></div>}
    </li>
  );
}

function Details({ pid, issue, busy, waiting, onFix, onVerify, onChange, onRemove }: {
  pid: string;
  issue: Issue;
  busy: boolean;
  waiting: boolean;
  onFix: () => void;
  onVerify: () => void;
  onChange: (changes: Changes) => void;
  onRemove: () => void;
}) {
  const files = useFiles();
  const { work, file, line } = issue;
  const workLink = work && formatRoute(work.type === 'team' ? { page: 'project', pid, team: work.id } : { page: 'project', pid, chat: work.id });
  return (
    <>
      {issue.details && <Markdown text={issue.details} className="text-sm" />}
      {issue.suggestion && (
        <div className="rounded-xl border border-sky-deep bg-sky-night px-4 py-3">
          <p className="mb-1 text-xs text-sky">{tr('الحل المقترح', 'Suggested fix')}</p>
          <Markdown text={issue.suggestion} className="text-sm" />
        </div>
      )}
      {issue.verified && <VerifiedBox pid={pid} result={issue.verified} />}
      {issue.note && <p className="text-[13px] leading-relaxed text-ink-muted"><span className="text-ink-subtle">{issue.status === 'resolved' ? tr('شلون انحلت: ', 'How it was resolved: ') : tr('كلام الـ Agent: ', 'What the agent said: ')}</span><bdi>{issue.note}</bdi></p>}
      {file && files && (
        <button type="button" onClick={() => files.open({ path: file, line: line ?? undefined })} className="flex max-w-full items-center gap-2 text-sky hover:text-sky-light"><PathText path={file} />{line && <span className="shrink-0 text-xs">{tr('سطر ', 'line ')}{line}</span>}</button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {issue.checking && <a href={formatRoute(checkingRoute(pid, issue.checking))} className={waiting ? buttons.primary : `${buttons.outline} hover:bg-raised`}><BadgeCheck size={15} />{waiting ? tr(' افتح محادثة التحقق ووافق', ' Open the verification chat to approve') : tr(' محادثة التحقق', ' Verification chat')}</a>}
        {issue.status === 'open' && <button type="button" disabled={busy} onClick={onFix} className={buttons.primary}><Sparkles size={15} />{tr(' صلّحها', ' Fix')}</button>}
        {isOpen(issue) && <button type="button" onClick={() => onChange({ status: 'resolved' })} className={buttons.outline}><Check size={15} />{tr(' انحلت', ' Resolved')}</button>}
        {isOpen(issue) && <button type="button" onClick={() => onChange({ status: 'ignored' })} className={buttons.ghost}><EyeOff size={15} />{tr(' اتركها', ' Dismiss')}</button>}
        {!isOpen(issue) && <button type="button" onClick={() => onChange({ status: 'open' })} className={buttons.outline}><RotateCcw size={15} />{tr(' افتحها من جديد', ' Reopen')}</button>}
        {(issue.status === 'open' || (issue.status === 'resolved' && !issue.verified?.ok)) && (
          <button type="button" title={issue.source.run ? tr('يعيد نفس الأمر اللي طلّعها', 'Runs the same command that exposed it') : tr('يفتح محادثة تقرا الكود بس وتحكم، وتصرف شوية توكنات', 'Opens a chat that only reads the code and gives a verdict. It uses a few tokens')} onClick={onVerify} className={buttons.ghost}><BadgeCheck size={15} />{tr(' تأكد إنها انحلت', " Verify it's resolved")}</button>
        )}
        {work && workLink && <a href={workLink} className={`${buttons.ghost} hover:bg-raised hover:text-ink`}>{work.type === 'team' ? tr('الفريق اللي اشتغل عليها', 'The team that worked on it') : tr('المحادثة اللي اشتغلت عليها', 'The chat that worked on it')}</a>}
        <span className="ms-auto flex items-center gap-1">
          <label className="flex items-center gap-2 text-xs text-ink-subtle">
            {tr('الأهمية', 'Severity')}
            <select value={issue.severity} onChange={(e) => onChange({ severity: e.target.value as Severity })} className="rounded-lg border border-line-strong bg-jet px-2 py-1.5 text-xs text-ink">
              {Object.entries(SEVERITIES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <IconButton label={tr('احذفها من القائمة', 'Delete from the list')} onClick={onRemove}><Trash2 size={15} /></IconButton>
        </span>
      </div>
    </>
  );
}

// شنو صار لما انعاد التحقق
function VerifiedBox({ pid, result }: { pid: string; result: Verified }) {
  const href = result.run && formatRoute({ page: 'project', pid, section: result.how === 'run' ? 'run' : 'checks', item: result.run });
  return (
    <div className={`rounded-xl border px-4 py-3 text-[13px] leading-relaxed ${result.ok ? 'border-sky-deep bg-sky-night' : 'border-amber/30 bg-amber/5'}`}>
      <p className={`mb-1 flex flex-wrap items-center gap-x-3 text-xs ${result.ok ? 'text-sky' : 'text-amber'}`}>
        <span className="flex items-center gap-1.5">{result.ok ? <BadgeCheck size={14} /> : <TriangleAlert size={14} />} {result.ok ? tr('تأكدنا من التصليح', 'The fix is verified') : tr('التحقق ما نجح، فبقت مفتوحة', "Verification didn't pass, so it stays open")}</span>
        {result.copy && <span className="text-ink-subtle">{tr('بالنسخة المعزولة', 'In the isolated copy')}</span>}
        {href && <a href={href} className="text-ink-subtle hover:text-ink">{result.how === 'run' ? tr('السجل', 'Log') : tr('محادثة التحقق', 'Verification chat')}</a>}
      </p>
      {result.how === 'check' ? <Markdown text={result.text} className="text-[13px]" /> : <p dir={dirOf(result.text)} className="text-ink-muted wrap-anywhere">{result.text}</p>}
    </div>
  );
}

function AddIssue({ pid, onClose }: { pid: string; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [kind, setKind] = useState<IssueKind>('bug');
  const [severity, setSeverity] = useState<Severity>('medium');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const done = await attempt(api.addIssue(pid, { title: title.trim(), details: details.trim(), kind, severity }));
    setBusy(false);
    if (done) onClose();
  };
  const label = 'mb-1.5 block text-[13px] text-ink-muted';
  return (
    <Dialog title={tr('سجّل مشكلة', 'Add issue')} note={tr('تنضاف للقائمة، وتكدر تخلي الـ Agent يصلّحها هسه أو بعدين.', 'It goes on the list, and the agent can fix it now or later.')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 pb-6">
        <div>
          <label htmlFor={`${id}t`} className={label}>{tr('شنو المشكلة', "What's the issue")}</label>
          <input id={`${id}t`} data-autofocus dir={dirOf(title)} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder={tr('زر الحفظ ما يشتغل بالموبايل', "The save button doesn't work on mobile")} className={textInput} />
        </div>
        <div>
          <label htmlFor={`${id}d`} className={label}>{tr('التفاصيل (مو لازم)', 'Details (optional)')}</label>
          <textarea id={`${id}d`} dir={dirOf(details)} value={details} maxLength={4000} rows={5} onChange={(e) => setDetails(e.target.value)} placeholder={tr('شلون تصير، وشنو المفروض يصير', 'How it happens, and what should happen instead')} className={textInput} />
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex-1 text-[13px] text-ink-muted">
            {tr('النوع', 'Type')}
            <select value={kind} onChange={(e) => setKind(e.target.value as IssueKind)} className={`${textInput} mt-1.5`}>{Object.entries(KINDS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
          </label>
          <label className="flex-1 text-[13px] text-ink-muted">
            {tr('الأهمية', 'Severity')}
            <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className={`${textInput} mt-1.5`}>{Object.entries(SEVERITIES).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
          </label>
        </div>
        <button type="submit" disabled={busy || !title.trim()} className={buttons.solid}>{tr('سجّلها', 'Add')}</button>
      </form>
    </Dialog>
  );
}
