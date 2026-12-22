// تشغيل المشروع من هنا: الأوامر تطلع من ملفاته، والأخطاء اللي تصير وهو شغال (بالترمينال أو بالمتصفح) تنزل بقائمة المشاكل
import { CircleAlert, ExternalLink, Play, Radar, Square, SquareTerminal } from 'lucide-react';
import { memo, useMemo, useState, type FormEvent } from 'react';
import { api, urls } from './client';
import { useFollow } from './follow';
import { NOUNS, ago, count, duration } from './format';
import { DIR, tr } from './lang';
import { useRun } from './live';
import { CopyButton, GoEnd, IconButton, Nucleus, attempt, buttons, textInput, toast, useNow, type Glow } from './parts';
import { useQuery } from './query';
import { formatRoute, go } from './route';
import { Blank, Crumb, Heading, Problem, SectionPage, Waiting } from './Section';
import { RUN_STATUS } from './text';
import { Opening, TopBar } from './TopBar';
import type { Project, RunCommand, RunInfo, RunLine, RunList } from './types';

const GLOW: Record<RunInfo['status'], Glow> = { running: 'running', done: 'done', failed: 'error', stopped: 'idle' };
const logOf = (pid: string, id: string) => formatRoute({ page: 'project', pid, section: 'run', item: id });

// التبويب ينفتح وية الضغطة نفسها، وإلا المتصفح يمنعه. العنوان يوصل بعدها
export async function openCaptured(pid: string, url: string) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  const made = await attempt(api.startPreview(pid, url));
  if (!made) return tab?.close();
  if (tab) tab.location.href = made.url;
  else toast(tr(`المتصفح منع التبويب الجديد. افتح ${made.url} بنفسك`, `The browser blocked the new tab. Open ${made.url} yourself`));
}

const LOGIN_NOTE = tr('عنوان المعاينة غير عنوان مشروعك. فإذا تسجيل الدخول مربوط بعنوان ثابت (مثل Keycloak أو Google)، ممكن يرفضه: سجّل دخولك بالعنوان الأصلي.', "The preview's address is different from your project's address. If sign-in is tied to a fixed address (such as Keycloak or Google), it may refuse: sign in at the original address.");

function Links({ pid, urls: list }: { pid: string; urls: string[] }) {
  const previewOnly = useQuery<RunList>(urls.run(pid)).data?.previewOnly;
  return (
    <ul className="space-y-1.5">
      {list.map((url) => (
        <li key={url} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <bdi dir="ltr" className="font-mono text-[12.5px] text-ink">{url}</bdi>
          <button type="button" onClick={() => openCaptured(pid, url)} title={LOGIN_NOTE} className="flex items-center gap-1.5 text-sky hover:text-sky-light"><Radar size={14} />{tr(' افتح والتقط الأخطاء', ' Open and capture errors')}</button>
          {!previewOnly && <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-ink-subtle hover:text-ink"><ExternalLink size={13} />{tr(' افتح عادي', ' Open normally')}</a>}
        </li>
      ))}
    </ul>
  );
}

export function RunView({ project }: { project: Project }) {
  const pid = project.id;
  const now = useNow();
  const { data, error } = useQuery<RunList>(urls.run(pid));
  const [starting, setStarting] = useState('');

  const start = async (input: Parameters<typeof api.startRun>[1], key: string) => {
    setStarting(key);
    const run = await attempt(api.startRun(pid, input));
    setStarting('');
    if (run) go({ page: 'project', pid, section: 'run', item: run.id });
  };
  const folders = useMemo(() => {
    const map = new Map<string, RunCommand[]>();
    for (const c of data?.commands ?? []) map.set(c.cwd, [...(map.get(c.cwd) ?? []), c]);
    return [...map];
  }, [data]);
  const running = data?.runs.filter((r) => r.status === 'running') ?? [];
  const past = data?.runs.filter((r) => r.status !== 'running') ?? [];

  return (
    <SectionPage icon={Play} title={tr('التشغيل', 'Run')} note={tr('شغّل مشروعك من هنا، وأي خطأ يطلع بالترمينال أو بالمتصفح ينزل بقائمة المشاكل لوحده، وتخلي الـ Agent يصلّحه بضغطة.', 'Run your project from here. Any error in the terminal or the browser lands on the issues list by itself, and the agent can fix it with one click.')}>
      {!data && (error ? <Problem error={error} /> : <Waiting />)}

      {running.length > 0 && (
        <section aria-label={tr('شغال هسه', 'Running now')}>
          <Heading>{tr('شغال هسه', 'Running now')}</Heading>
          <ul className="space-y-2.5">
            {running.map((r) => (
              <li key={r.id} className="space-y-3 rounded-[16px] border border-sky-deep bg-sky-night px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <Nucleus state="running" size={19} />
                  <a href={logOf(pid, r.id)} className="min-w-0 flex-1 truncate text-[14px] font-medium hover:text-sky-light"><bdi>{r.name}</bdi>{r.cwd && <bdi dir="ltr" className="ms-2 font-mono text-xs font-normal text-ink-subtle">{r.cwd}</bdi>}</a>
                  {r.issues.length > 0 && <Caught pid={pid} run={r} />}
                  <a href={logOf(pid, r.id)} className={`${buttons.ghost} hover:bg-raised hover:text-ink`}><SquareTerminal size={15} />{tr(' السجل', ' Log')}</a>
                  <button type="button" onClick={() => attempt(api.stopRun(pid, r.id))} className={buttons.outline}><Square size={13} />{tr(' وقّفه', ' Stop')}</button>
                </div>
                {r.urls.length > 0 && <Links pid={pid} urls={r.urls} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && (
        <section aria-label={tr('أوامر المشروع', 'Project commands')}>
          <Heading>{tr('أوامر المشروع', 'Project commands')}</Heading>
          {folders.length > 0 ? (
            <div className="overflow-hidden rounded-[18px] surface">
              {folders.map(([cwd, list]) => (
                <div key={cwd} className="border-t border-line first:border-t-0">
                  {folders.length > 1 && <p className="px-4 pb-0.5 pt-3 text-xs text-ink-subtle">{cwd ? <bdi dir="ltr" className="font-mono">{cwd}</bdi> : tr('المجلد الرئيسي', 'Main folder')}</p>}
                  <ul className="py-1">
                    {list.map((c) => {
                      const on = running.some((r) => r.command === c.command && r.cwd === c.cwd);
                      return (
                        <li key={c.id} className="flex items-center gap-3 px-4 py-1.5">
                          <bdi className="w-36 shrink-0 truncate text-page text-[13.5px] text-ink max-sm:w-auto max-sm:flex-1">{c.name}</bdi>
                          <code dir="ltr" className="min-w-0 flex-1 truncate text-page font-mono text-xs text-ink-subtle max-sm:hidden">{c.command}</code>
                          <button type="button" disabled={on || starting !== ''} onClick={() => start({ id: c.id }, c.id)} className={`${buttons.ghost} !text-sky`}>{starting === c.id ? <Nucleus state="running" size={15} /> : <Play size={14} />} {on ? tr('شغال', 'Running') : tr('شغّل', 'Run')}</button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          ) : <Blank icon={SquareTerminal} title={tr('ما لكينا أوامر تشغيل جاهزة', 'We found no ready-made run commands')}>{tr('اكتب الأمر اللي تشغّل بيه مشروعك، وينحفظ بالقائمة تحت.', "Write the command you run your project with, and it's saved in the list below.")}</Blank>}
        </section>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-4">
        <OneLine
          title={tr('أمر ثاني', 'Another command')}
          note={tr('يشتغل بمجلد المشروع، بنفس صلاحياتك بالترمينال.', 'Runs in the project folder, with the same permissions you have in the terminal.')}
          label={tr('الأمر', 'Command')}
          placeholder="npm run dev"
          action={tr('شغّل', 'Run')}
          onSubmit={(command) => start({ command }, 'own')}
        />
        <OneLine
          title={tr('مشروعك شغال من مكان ثاني؟', 'Is your project running somewhere else?')}
          note={tr(`انطيني عنوانه، ونفتحه ونلتقط أخطاء المتصفح. ${LOGIN_NOTE}`, `Give me its address, and we'll open it and capture browser errors. ${LOGIN_NOTE}`)}
          label={tr('عنوان المشروع', 'Project address')}
          placeholder="http://localhost:3000"
          action={tr('افتح والتقط', 'Open and capture')}
          onSubmit={(url) => openCaptured(pid, url)}
        />
      </div>

      {data && data.previews.length > 0 && (
        <section aria-label={tr('المعاينات المفتوحة', 'Open previews')}>
          <Heading>{tr('نلتقط الأخطاء من', 'Capturing errors from')}</Heading>
          <ul className="divide-y divide-line rounded-[16px] surface">
            {data.previews.map((p) => (
              <li key={p.target} className="flex items-center gap-3 py-2 pe-2 ps-4 text-[13px]">
                <Radar size={15} className="shrink-0 text-sky" />
                <bdi dir="ltr" className="min-w-0 flex-1 truncate text-page font-mono text-[12.5px]">{p.target}</bdi>
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-sky hover:text-sky-light">{tr('افتح المعاينة', 'Open preview')}</a>
                <IconButton label={tr('وقّف الالتقاط', 'Stop capturing')} onClick={() => attempt(api.stopPreview(pid, p.target))}><Square size={13} /></IconButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      {past.length > 0 && (
        <section aria-label={tr('اللي اشتغل من قبل', 'What ran before')}>
          <Heading>{tr('اللي اشتغل من قبل', 'What ran before')}</Heading>
          <ul className="divide-y divide-line overflow-hidden rounded-[16px] surface">
            {past.map((r) => (
              <li key={r.id}>
                <a href={logOf(pid, r.id)} className="flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors hover:bg-raised/60">
                  <Nucleus state={GLOW[r.status]} size={16} />
                  <bdi className="min-w-0 flex-1 truncate text-page">{r.name}</bdi>
                  {r.issues.length > 0 && <span className="text-xs text-danger">{count(r.issues.length, NOUNS.issue)}</span>}
                  <span className="shrink-0 text-xs text-ink-subtle">{RUN_STATUS[r.status]} · {ago(r.endedAt ?? r.startedAt, now)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </SectionPage>
  );
}

const Caught = ({ pid, run }: { pid: string; run: RunInfo }) => (
  <a href={formatRoute({ page: 'project', pid, section: 'issues', item: run.issues.length === 1 ? String(run.issues[0]) : undefined })} className="flex shrink-0 items-center gap-1.5 text-[13px] text-danger hover:underline"><CircleAlert size={14} />{tr(' التقطنا ', ' Captured ')}{count(run.issues.length, NOUNS.issue)}</a>
);

function OneLine({ title, note, label, placeholder, action, onSubmit }: { title: string; note: string; label: string; placeholder: string; action: string; onSubmit: (text: string) => void }) {
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onSubmit(text.trim());
  };
  return (
    <form onSubmit={submit} className="flex flex-col rounded-[16px] surface p-4">
      <h2 className="text-[14px] font-medium">{title}</h2>
      <p className="mb-3 mt-1 text-xs leading-relaxed text-ink-subtle">{note}</p>
      <div className="mt-auto flex gap-2">
        <input dir="ltr" aria-label={label} value={text} maxLength={1000} spellCheck={false} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className={`${textInput} min-w-0 flex-1 font-mono !text-[13px]`} />
        <button type="submit" disabled={!text.trim()} className={buttons.solid}>{action}</button>
      </div>
    </form>
  );
}

// ---- سجل تشغيل واحد ----
const BAD = /\b(error|exception|traceback|fatal|failed|unhandled|panic)\b|✖|ERR!/i;
const CHUNK = 200; // السجل يكبر من آخره بس: القطع القديمة ما تنرسم من جديد

const Chunk = memo(function Chunk({ lines }: { lines: RunLine[] }) {
  return <>{lines.map((l) => <div key={l.n} className={`min-h-[1lh] ${BAD.test(l.t) ? 'text-danger' : ''}`}>{l.t}</div>)}</>;
}, (a, b) => a.lines.length === b.lines.length && a.lines[0] === b.lines[0]);

function chunksOf(lines: RunLine[]): RunLine[][] {
  const map = new Map<number, RunLine[]>();
  for (const l of lines) {
    const at = Math.floor(l.n / CHUNK);
    const list = map.get(at);
    if (list) list.push(l);
    else map.set(at, [l]);
  }
  return [...map.values()];
}

export function RunLog({ project, id }: { project: Project; id: string }) {
  const pid = project.id;
  const { state, error } = useRun(pid, id);
  const back = formatRoute({ page: 'project', pid, section: 'run' });
  if (!state) {
    return (
      <Opening title={error ? tr('السجل ما موجود', "The log doesn't exist") : ''} error={error?.text}>
        <a href={back} className={`${buttons.outline} hover:bg-raised`}>{tr('رجوع للتشغيل', 'Back to Run')}</a>
      </Opening>
    );
  }
  return (
    <>
      <TopBar icon={<Nucleus state={GLOW[state.status]} size={18} />} title={<Crumb href={back} parent={tr('التشغيل', 'Run')}>{state.name}</Crumb>} />
      <Log pid={pid} run={state} />
    </>
  );
}

export function LogBox({ run, className = '' }: { run: RunInfo & { lines: RunLine[] }; className?: string }) {
  const on = run.status === 'running';
  const { scroller, content, away, goEnd } = useFollow(on);
  return (
    <div className={`relative min-h-0 ${className}`}>
      <div ref={scroller} tabIndex={0} role="log" aria-label={tr(`سجل ${run.name}`, `Log of ${run.name}`)} className="h-full overflow-auto overscroll-contain outline-none">
        <div ref={content} dir="ltr" className="px-5 py-4 text-left font-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap text-ink-muted wrap-anywhere">
          {chunksOf(run.lines).map((lines) => <Chunk key={Math.floor(lines[0].n / CHUNK)} lines={lines} />)}
          {!run.lines.length && <p dir={DIR} className="font-sans text-ink-subtle">{on ? tr('ما طبع شي لحد هسه…', 'Nothing printed so far…') : tr('ما طبع شي.', 'Nothing was printed.')}</p>}
        </div>
      </div>
      {away && <GoEnd onClick={goEnd} />}
    </div>
  );
}

function Log({ pid, run }: { pid: string; run: RunInfo & { lines: RunLine[] } }) {
  const on = run.status === 'running';
  const now = useNow(on ? 1000 : 60_000);
  const commands = useQuery<RunList>(urls.run(pid)).data?.commands;
  const again = async () => {
    const ready = commands?.find((c) => c.command === run.command && c.cwd === run.cwd);
    const next = await attempt(api.startRun(pid, ready ? { id: ready.id } : { command: run.command, cwd: run.cwd }));
    if (next) go({ page: 'project', pid, section: 'run', item: next.id }, { replace: true });
  };
  return (
    <>
      <div className="space-y-3 border-b border-line px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <span className={on ? 'text-sky' : run.status === 'failed' ? 'text-danger' : 'text-ink-muted'}>{RUN_STATUS[run.status]}{run.status === 'failed' && run.code !== null && <>{tr(' (رمز ', ' (code ')}<bdi dir="ltr">{run.code}</bdi>)</>}</span>
          <span className="text-ink-subtle">{duration((run.endedAt ?? Math.max(now, run.startedAt)) - run.startedAt)}</span>
          {run.issues.length > 0 && <Caught pid={pid} run={run} />}
          <code dir="ltr" className="min-w-0 max-w-full flex-1 truncate text-page font-mono text-xs text-ink-subtle" title={run.command}>{run.command}</code>
          <CopyButton label={tr('انسخ السجل', 'Copy log')} text={run.lines.map((l) => l.t).join('\n')} />
          {on ? <button type="button" onClick={() => attempt(api.stopRun(pid, run.id))} className={buttons.outline}><Square size={13} />{tr(' وقّفه', ' Stop')}</button> : !run.copy && <button type="button" onClick={again} className={buttons.solid}><Play size={14} />{tr(' شغّله من جديد', ' Run again')}</button>}
        </div>
        {on && run.urls.length > 0 && <Links pid={pid} urls={run.urls} />}
      </div>
      <LogBox run={run} className="flex-1" />
    </>
  );
}
