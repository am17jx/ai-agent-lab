// الفحوصات: كل فحص موظف متخصص يقرا المشروع وما يعدّل عليه، واللي يلكاه ينزل بقائمة المشاكل
import { Bug, ChevronDown, FlaskConical, Package, Palette, Play, ShieldCheck, Square, Wrench, Zap, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { ChatView } from './ChatView';
import { api, urls } from './client';
import { NOUNS, ago, count, duration, tokens } from './format';
import { tr } from './lang';
import { useApp } from './live';
import { Markdown } from './Markdown';
import { IconButton, Nucleus, Segmented, attempt, buttons, useNow } from './parts';
import { ModelPicker, useInfo } from './Pickers';
import { useQuery } from './query';
import { formatRoute } from './route';
import { Crumb, Heading, Problem, SectionPage, Waiting } from './Section';
import { spent } from './spending';
import { useStored } from './storage';
import { CHECK_STATUS, VERIFY_NAME, usableModel } from './text';
import type { Catalog, CheckId, CheckRun, Effort, Project } from './types';
import { useTrusted } from './useTrusted';

const ICONS: Record<CheckId, LucideIcon> = { security: ShieldCheck, bugs: Bug, design: Palette, performance: Zap, tests: FlaskConical, deps: Package, quality: Wrench };
const HISTORY = 12;

interface Options {
  scope: CheckRun['scope'];
  model: string;
  effort: Effort | null;
}
const DEFAULTS: Options = { scope: 'all', model: 'default', effort: null };

const isActive = (r?: CheckRun) => r?.status === 'running' || r?.status === 'queued';
const sessionOf = (pid: string, run: CheckRun) => formatRoute({ page: 'project', pid, section: 'checks', item: run.id });
const resultOf = (r: CheckRun) => {
  if (r.status !== 'done') return CHECK_STATUS[r.status];
  if (r.check === 'verify') return tr(`انحلت ${r.verdicts?.filter((v) => v.fixed).length ?? 0} من ${r.issues?.length ?? 0}`, `${r.verdicts?.filter((v) => v.fixed).length ?? 0} of ${r.issues?.length ?? 0} fixed`);
  if (r.found) return tr(`لكى ${count(r.found, NOUNS.issue)}`, `Found ${count(r.found, NOUNS.issue)}`);
  return r.known ? tr('بس مشاكل مسجلة من قبل', 'Only issues already on the list') : tr('ما لكى شي', 'Found nothing');
};

export function ChecksView({ project }: { project: Project }) {
  const pid = project.id;
  const now = useNow();
  const catalog = useQuery<Catalog>(urls.catalog);
  const { data } = useQuery<{ runs: CheckRun[] }>(urls.checks(pid));
  const [saved, setSaved] = useStored<Partial<Options>>('checks', DEFAULTS);
  const [picked, setPicked] = useState<ReadonlySet<CheckId>>(new Set());
  const [starting, setStarting] = useState(false);
  const trusted = useTrusted(project);
  const info = useInfo().data;
  const options = { ...DEFAULTS, ...saved, model: usableModel(saved.model ?? DEFAULTS.model, info) };
  const set = (changes: Partial<Options>) => setSaved({ ...options, ...changes });

  const runs = data?.runs ?? [];
  const active = new Map<CheckRun['check'], CheckRun>(runs.filter(isActive).map((r) => [r.check, r]));
  const checks = catalog.data?.checks ?? [];
  const chosen = checks.map((c) => c.id).filter((id) => picked.has(id) && !active.has(id));
  const past = runs.filter((r) => !isActive(r)).slice(0, HISTORY);

  const toggle = (id: CheckId) => setPicked((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const start = async (ids: CheckId[]) => {
    setStarting(true);
    const done = await trusted(() => api.startChecks(pid, { checks: ids, ...options }));
    setStarting(false);
    if (done) setPicked(new Set());
  };

  return (
    <SectionPage
      icon={ShieldCheck}
      title={tr('الفحوصات', 'Checks')}
      note={tr('كل فحص موظف متخصص يقرا المشروع بدون ما يعدّل عليه. يتأكد من كل مشكلة بالكود، ويسجلها بقائمة المشاكل حتى تقرر شنو تصلّح.', 'Each check is a specialist that reads the project without changing it. It confirms every issue in the code and adds it to the issues list, so you decide what to fix.')}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] surface px-4 py-3">
        <Segmented
          label={tr('شنو ينفحص', 'What to check')}
          value={options.scope}
          onChange={(scope) => set({ scope })}
          options={[{ value: 'all', label: tr('المشروع كله', 'Whole project') }, { value: 'changes', label: tr('التغييرات بس', 'Changes only'), title: tr('اللي تغيّر وما انحفظ بـ git. أسرع ويصرف أقل', "What has changed and isn't committed to git. Faster and uses less") }]}
        />
        <ModelPicker side="bottom" label={tr('موديل الفحص', 'Check model')} model={options.model} effort={options.effort} onModel={(model) => set({ model })} onEffort={(effort) => set({ effort })} />
        <button type="button" disabled={!chosen.length || starting} onClick={() => start(chosen)} className={`${buttons.primary} ms-auto`}><Play size={15} /> {chosen.length ? tr(`شغّل ${count(chosen.length, NOUNS.check)}`, `Run ${count(chosen.length, NOUNS.check)}`) : tr('حدد الفحوصات', 'Choose checks')}</button>
      </div>

      {catalog.error && !checks.length && <Problem error={catalog.error} />}
      {!catalog.error && !checks.length && <Waiting />}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
        {checks.map((check) => (
          <Card
            key={check.id}
            pid={pid}
            check={check}
            now={now}
            run={active.get(check.id) ?? runs.find((r) => r.check === check.id)}
            picked={picked.has(check.id)}
            disabled={starting}
            onPick={() => toggle(check.id)}
            onStart={() => start([check.id])}
          />
        ))}
      </ul>

      {past.length > 0 && (
        <section aria-label={tr('الفحوصات السابقة', 'Past checks')}>
          <Heading>{tr('اللي صار من قبل', 'What ran before')}</Heading>
          <ul className="overflow-hidden rounded-[18px] surface">
            {past.map((run) => <Past key={run.id} pid={pid} run={run} name={checks.find((c) => c.id === run.check)?.name ?? (run.check === 'verify' ? VERIFY_NAME : run.check)} now={now} />)}
          </ul>
        </section>
      )}
    </SectionPage>
  );
}

function Card({ pid, check, run, now, picked, disabled, onPick, onStart }: {
  pid: string;
  check: Catalog['checks'][number];
  run?: CheckRun; // الشغال، وإلا آخر واحد
  now: number;
  picked: boolean;
  disabled: boolean;
  onPick: () => void;
  onStart: () => void;
}) {
  const Icon = ICONS[check.id] ?? ShieldCheck;
  const chat = useApp()?.chats.find((c) => c.id === run?.id);
  const active = isActive(run);
  const waiting = active && !!chat?.waiting;
  return (
    <li className={`relative flex flex-col gap-3 rounded-[16px] border p-4 transition-colors ${waiting ? 'border-neon-rose/50 bg-rose-night' : picked && !active ? 'border-cerulean bg-sky-night' : 'border-line bg-card/60 hover:border-line-bold'}`}>
      <div className="flex items-start gap-3">
        {active ? <span className="mt-0.5"><Nucleus state={waiting ? 'waiting' : run!.status === 'queued' ? 'idle' : 'running'} size={20} /></span> : <Icon size={19} strokeWidth={1.7} className="mt-0.5 shrink-0 text-sky" />}
        <div className="min-w-0 flex-1">
          <h3 className="text-[14.5px] font-medium">{check.name}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-subtle">{check.note}</p>
        </div>
        {/* البطاقة كلها تنضغط للتحديد، والأزرار فوكاها */}
        {!active && <label className="after:absolute after:inset-0 after:cursor-pointer after:rounded-[16px]"><input type="checkbox" aria-label={tr(`حدد فحص ${check.name}`, `Select the ${check.name} check`)} checked={picked} onChange={onPick} className="size-4 accent-cerulean" /></label>}
      </div>
      <div className="mt-auto flex min-h-8 items-center gap-2 text-xs text-ink-subtle">
        {run ? (
          <a href={sessionOf(pid, run)} className={`relative z-[1] min-w-0 truncate hover:text-ink ${waiting ? 'text-rose-light' : active ? 'text-sky' : run.status === 'error' ? 'text-danger' : ''}`}>
            {waiting ? tr('ينتظر قرارك', 'Waiting for your decision') : active ? `${CHECK_STATUS[run.status]}${run.found ? tr(` · لكى ${count(run.found, NOUNS.issue)}`, ` · found ${count(run.found, NOUNS.issue)}`) : ''}` : `${resultOf(run)} · ${ago(run.endedAt ?? run.at, now)}`}
          </a>
        ) : <span>{tr('ما انفحص بعد', 'Not checked yet')}</span>}
        <span className="relative z-[1] ms-auto">
          {active
            ? <IconButton small label={tr(`وقّف فحص ${check.name}`, `Stop the ${check.name} check`)} onClick={() => attempt(api.stopCheck(pid, run!.id))}><Square size={13} /></IconButton>
            : <button type="button" disabled={disabled} onClick={onStart} className={`${buttons.ghost} !px-2.5 !py-1 !text-sky`}>{tr('افحص', 'Check')}</button>}
        </span>
      </div>
    </li>
  );
}

function Past({ pid, run, name, now }: { pid: string; run: CheckRun; name: string; now: number }) {
  const [open, setOpen] = useState(false);
  const total = spent(run.usage);
  const took = run.startedAt && run.endedAt ? duration(run.endedAt - run.startedAt) : '';
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-2.5 text-start text-[13px] transition-colors hover:bg-raised/60">
        <span className="min-w-0 flex-1">
          <span className="text-ink">{name}</span>{run.scope === 'changes' && <span className="text-ink-subtle">{tr(' · التغييرات بس', ' · changes only')}</span>}
          <span className={`block text-xs ${run.status === 'error' ? 'text-danger' : 'text-ink-subtle'}`}>{resultOf(run)}</span>
        </span>
        <span className="shrink-0 text-end text-xs leading-5 text-ink-subtle">{total > 0 && <><bdi dir="ltr" className="tabular-nums text-ink-muted">{tokens(total)}</bdi>{tr(' توكن', ' tokens')}<br /></>}{ago(run.endedAt ?? run.at, now)}</span>
        <ChevronDown size={15} aria-hidden className={`shrink-0 text-ink-subtle transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-line bg-card px-4 py-3.5">
          {run.error && <p dir="auto" className="text-[13px] text-danger wrap-anywhere">{run.error}</p>}
          {run.summary && <Markdown text={run.summary} className="text-sm" />}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <a href={sessionOf(pid, run)} className="text-sky hover:text-sky-light">{tr('افتح جلسة الفحص', 'Open the check session')}</a>
            {run.found + run.known > 0 && <a href={formatRoute({ page: 'project', pid, section: 'issues' })} className="text-sky hover:text-sky-light">{tr('قائمة المشاكل', 'Issues list')}</a>}
            {took && <span className="text-xs text-ink-subtle">{tr('أخذ ', 'Took ')}{took}</span>}
          </p>
        </div>
      )}
    </li>
  );
}

// جلسة الفحص نفسها: تشوف شنو قرا، وتكدر تسأله عن نتيجته
export function CheckSession({ project, id }: { project: Project; id: string }) {
  const pid = project.id;
  const run = useQuery<{ runs: CheckRun[] }>(urls.checks(pid)).data?.runs.find((r) => r.id === id);
  const verify = run?.check === 'verify';
  const issue = run?.issues?.length === 1 ? String(run.issues[0]) : undefined;
  const name = useQuery<Catalog>(urls.catalog).data?.checks.find((c) => c.id === run?.check)?.name;
  return (
    <ChatView
      project={project}
      cid={id}
      isNew={false}
      title={verify
        ? <Crumb href={formatRoute({ page: 'project', pid, section: 'issues', item: issue })} parent={tr('المشاكل', 'Issues')}>{VERIFY_NAME}{issue && ` #${issue}`}</Crumb>
        : <Crumb href={formatRoute({ page: 'project', pid, section: 'checks' })} parent={tr('الفحوصات', 'Checks')}>{name ?? tr('فحص', 'Check')}</Crumb>}
      hero={<p className="text-center text-sm text-ink-subtle">{run?.status === 'queued' ? tr('ينتظر دوره: فحصين يشتغلون بنفس الوقت، والباقي بعدهم.', 'Waiting its turn: two checks run at a time, and the rest follow.') : tr('ما بدا بعد.', "Hasn't started yet.")}</p>}
    />
  );
}
