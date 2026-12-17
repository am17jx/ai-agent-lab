// اختبارات المشروع داخل النسخة المعزولة: تعرف النتيجة قبل ما تدمج، والفشل يرجع للـ Agent بضغطة
import { FlaskConical, Play, Square, SquareTerminal, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { NOUNS, ago, count, duration } from './format';
import { tr } from './lang';
import { useRun } from './live';
import { Nucleus, attempt, buttons, useNow, type Glow } from './parts';
import { invalidate } from './query';
import { LogBox } from './RunView';
import { useStored } from './storage';
import type { CopyTests } from './types';

type Job = NonNullable<CopyTests['job']>;

// ملف تغيّر بعد ما خلص الاختبار: نتيجته ما تنطبق على اللي راح يندمج
export const isStale = ({ job, touchedAt }: CopyTests) => Boolean(job?.endedAt && touchedAt > job.endedAt);

const GLOW: Record<Job['status'], Glow> = { running: 'running', done: 'done', failed: 'error', stopped: 'idle' };

function statusText(job: Job, stale: boolean): { text: string; tone: string } {
  const isTest = job.command.startsWith('test');
  const passed = isTest ? tr('الاختبارات نجحت', 'Tests passed') : tr(`${job.command} نجح`, `${job.command} passed`);
  if (job.status === 'running') return { text: job.step === 'install' ? tr('يجهّز المكتبات بالنسخة…', "Preparing the copy's packages…") : isTest ? tr('الاختبارات تشتغل…', 'Running tests…') : tr(`يشتغل ${job.command}…`, `Running ${job.command}…`), tone: 'text-sky' };
  if (job.status === 'stopped') return { text: tr('أوقفته قبل ما يكمل', 'You stopped it before it finished'), tone: 'text-ink-muted' };
  if (job.status === 'failed') return { text: job.error || (job.step === 'install' ? tr('المكتبات ما انتصبت، فالاختبار ما اشتغل', "The packages didn't install, so the test didn't run") : isTest ? tr('الاختبارات فشلت', 'Tests failed') : tr(`${job.command} فشل`, `${job.command} failed`)), tone: 'text-danger' };
  return stale ? { text: tr(`${passed}، بس تغيّرت ملفات بعدها`, `${passed}, but files have changed since`), tone: 'text-amber' } : { text: passed, tone: 'text-sky' };
}

export function CopyTestsBox({ pid, id, tests, busy, canSend, notes, onSendBack, trusted }: {
  pid: string;
  id: string;
  tests: CopyTests;
  busy: boolean;
  canSend: boolean;
  notes: number;
  onSendBack: (run: string) => void;
  trusted: <T>(work: () => Promise<T>) => Promise<T | undefined>;
}) {
  const { commands, env, job } = tests;
  const now = useNow(job?.status === 'running' ? 1000 : 30_000);
  const [picked, setPicked] = useState<string | null>(null);
  const [withEnv, setWithEnv] = useStored(`copy-env:${pid}`, false);
  const [log, setLog] = useState(false);
  const [starting, setStarting] = useState(false);
  if (!commands.length) return <p className="text-xs text-ink-subtle">{tr('ما لكينا أمر اختبار أو بناء بهذا المشروع، فالتغييرات ما تنفحص من هنا قبل الدمج.', "We found no test or build command in this project, so changes can't be checked from here before merging.")}</p>;

  const command = commands.find((c) => c.id === (picked ?? job?.commandId)) ?? commands[0];
  const running = job?.status === 'running';
  const stale = isStale(tests);
  const status = job && statusText(job, stale);
  const isTest = command.name.startsWith('test');
  const start = async () => {
    setStarting(true);
    await trusted(() => api.testCopy(pid, id, command.id, withEnv && env.length > 0));
    invalidate((key) => key === urls.copyTests(pid, id));
    setStarting(false);
  };
  return (
    <section aria-label={tr('اختبارات النسخة', 'Copy tests')} className="overflow-hidden rounded-[16px] surface">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3">
        {job ? <Nucleus state={GLOW[job.status]} size={18} /> : <FlaskConical size={17} strokeWidth={1.7} className="shrink-0 text-sky" />}
        <div className="min-w-[180px] flex-1 text-[13.5px]">
          <p role="status" dir={status ? dirOf(status.text) : undefined} className={`text-page ${status?.tone ?? 'text-ink'}`}>{status?.text ?? tr('جرّب التغييرات قبل ما تدمجها', 'Try the changes before you merge them')}</p>
          <p className="mt-0.5 text-xs text-ink-subtle">
            {running ? duration(Math.max(0, now - job.startedAt)) : job?.endedAt ? tr(`${ago(job.endedAt, now)} · أخذ ${duration(job.endedAt - job.startedAt)}`, `${ago(job.endedAt, now)} · took ${duration(job.endedAt - job.startedAt)}`) : tr('تشتغل داخل النسخة، ومشروعك ما يتأثر', "They run inside the copy, and your project isn't affected")}
            {!running && command.install && tr(' · المكتبات تنتصب بالنسخة أول، وممكن تاخذ وقت', ' · packages are installed in the copy first, which can take a while')}
          </p>
        </div>
        {commands.length > 1 && !running && (
          <select aria-label={tr('شنو يشتغل', 'What to run')} value={command.id} onChange={(e) => setPicked(e.target.value)} className="max-w-[190px] rounded-lg border border-line-strong bg-jet px-2 py-1.5 text-xs text-ink">
            {commands.map((c) => <option key={c.id} value={c.id}>{c.name}{c.cwd ? ` (${c.cwd})` : ''}</option>)}
          </select>
        )}
        {job?.run && <button type="button" aria-expanded={log} onClick={() => setLog(!log)} className={buttons.ghost}><SquareTerminal size={15} />{tr(' السجل', ' Log')}</button>}
        {running
          ? <button type="button" disabled={!job.run} onClick={() => job.run && attempt(api.stopRun(pid, job.run))} className={buttons.outline}><Square size={13} />{tr(' وقّفه', ' Stop')}</button>
          : <button type="button" disabled={busy || starting} onClick={start} className={buttons.solid}><Play size={14} /> {isTest ? tr('شغّل الاختبارات', 'Run tests') : tr(`شغّل ${command.name}`, `Run ${command.name}`)}</button>}
      </div>
      {env.length > 0 && !running && (
        <label className="flex cursor-pointer items-start gap-2.5 border-t border-line px-4 py-2.5 text-xs leading-relaxed text-ink-subtle">
          <input type="checkbox" checked={withEnv} onChange={(e) => setWithEnv(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-cerulean" />
          <span>{tr('انسخ ', 'Copy ')}<bdi dir="ltr" className="font-mono text-ink-muted">{env.join(', ')}</bdi>{tr(' للنسخة وية التشغيل. إذا بيها أسرار، الـ Agent اللي يشتغل بهاي النسخة يكدر يقراها.', ' into the copy for this run. If they hold secrets, the agent working in this copy can read them.')}</span>
        </label>
      )}
      {job?.status === 'failed' && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line px-4 py-3">
          <ul className="min-w-[200px] flex-1 space-y-1 text-[13px]">
            {job.failures.slice(0, 6).map((f, i) => (
              <li key={i} dir="ltr" className="text-left text-ink-muted wrap-anywhere">{f.title}{f.file && <span className="ms-2 font-mono text-[11.5px] text-ink-subtle">{f.file}{f.line ? `:${f.line}` : ''}</span>}</li>
            ))}
            {job.failures.length > 6 && <li className="text-xs text-ink-subtle">{tr('و ', 'and ')}{job.failures.length - 6}{tr(' بعد بالسجل', ' more in the log')}</li>}
          </ul>
          {job.run && canSend && <button type="button" disabled={busy} onClick={() => onSendBack(job.run!)} className={buttons.outline}><Undo2 size={14} />{tr(' رجّع الفشل للـ Agent', ' Send the failure back to the agent')}{notes > 0 && tr(` وية ${count(notes, NOUNS.note)}`, ` with ${count(notes, NOUNS.note)}`)}</button>}
        </div>
      )}
      {log && job?.run && <RunOutput key={job.run} pid={pid} id={job.run} />}
    </section>
  );
}

function RunOutput({ pid, id }: { pid: string; id: string }) {
  const { state, error } = useRun(pid, id);
  if (!state) return <p className="border-t border-line px-4 py-3 text-xs text-ink-subtle">{error ? tr('السجل ما عاد موجود.', 'The log no longer exists.') : tr('يفتح السجل…', 'Opening the log…')}</p>;
  return <LogBox run={state} className="h-72 border-t border-line bg-jet" />;
}
