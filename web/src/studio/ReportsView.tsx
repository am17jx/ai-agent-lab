// التقارير: وثائق معروفة بهندسة البرمجيات، جاهزة للطلب. موظف يقرا المشروع ويكتب الوحدة منها، وتبقى محفوظة هنا
import { Blocks, Check, Download, FileText, FolderDown, Gauge, MessageSquareText, PencilLine, Plus, Printer, ShieldCheck, Square, Trash2, Workflow, type LucideIcon } from 'lucide-react';
import { useCallback, useId, useState, type FormEvent } from 'react';
import { ChatView } from './ChatView';
import { api, urls } from './client';
import { RepairContext } from './Diagram';
import { dirOf } from './direction';
import { replaceDraft } from './drafts';
import { useFiles } from './files';
import { NOUNS, ago, count } from './format';
import { LANG, tr } from './lang';
import { useApp } from './live';
import { Markdown } from './Markdown';
import { ConfirmDialog, Dialog, IconButton, Nucleus, Segmented, Switch, attempt, buttons, textInput, toast, useNow } from './parts';
import { ModelPicker, useInfo } from './Pickers';
import { useQuery } from './query';
import { formatRoute, go } from './route';
import { Crumb, Heading, Problem, SectionPage, Waiting } from './Section';
import { useStored } from './storage';
import { CHECK_STATUS, usableModel } from './text';
import type { Catalog, Effort, Project, Report, ReportDocument, ReportList, ReportRun, ReportType } from './types';
import { useTrusted } from './useTrusted';

const ICONS: Record<string, LucideIcon> = { security: ShieldCheck, architecture: Blocks, diagrams: Workflow, quality: Gauge, docs: FileText, custom: PencilLine };
const CUSTOM = { id: 'custom', name: tr('أنواعك', 'Your types') };

interface Options {
  language: Report['language'];
  model: string;
  effort: Effort | null;
}
const DEFAULTS: Options = { language: LANG, model: 'default', effort: null };

const isActive = (r: ReportRun) => r.status === 'running' || r.status === 'queued';
const hrefOf = (pid: string, item?: string, session = false) => formatRoute({ page: 'project', pid, section: 'reports', item, session });

export function ReportsView({ project }: { project: Project }) {
  const pid = project.id;
  const now = useNow();
  const catalog = useQuery<Catalog>(urls.catalog);
  const { data } = useQuery<ReportList>(urls.reports(pid));
  const [saved, setSaved] = useStored<Partial<Options>>('reports', {});
  const [chosen, setChosen] = useState<ReportType | null>(null);
  const [editing, setEditing] = useState<ReportType | 'new' | null>(null);
  const trusted = useTrusted(project);
  const info = useInfo().data;
  const options = { ...DEFAULTS, ...saved, model: usableModel(saved.model ?? DEFAULTS.model, info) };
  const set = (changes: Partial<Options>) => setSaved({ ...saved, ...changes });

  const { groups = [], types = [] } = catalog.data?.reports ?? {};
  const reports = data?.reports ?? [];
  const runs = data?.runs ?? [];
  const nameOf = (id: string) => types.find((t) => t.id === id)?.name ?? id;
  const shown = types.filter((t) => !t.removed);

  return (
    <SectionPage
      icon={FileText}
      title={tr('التقارير', 'Reports')}
      note={tr('وثائق معروفة بهندسة البرمجيات، جاهزة للطلب. تختار وحدة، وموظف متخصص يقرا كودك ويكتبها بمخططاتها، بدون ما يعدّل شي بالمشروع.', 'Well-known software engineering documents, ready to order. You pick one, and a specialist reads your code and writes it with its diagrams, without changing anything in the project.')}
      actions={<button type="button" onClick={() => setEditing('new')} className={buttons.solid}><Plus size={15} />{tr(' نوع جديد', ' New type')}</button>}
    >
      {(reports.length > 0 || runs.length > 0) && (
        <section aria-label={tr('تقاريرك', 'Your reports')}>
          <Heading aside={reports.length > 0 && <span className="text-xs tabular-nums text-ink-subtle">{count(reports.length, NOUNS.report)}</span>}>{tr('تقاريرك', 'Your reports')}</Heading>
          <ul className="overflow-hidden rounded-[18px] surface">
            {runs.map((run) => <RunRow key={run.id} pid={pid} run={run} name={nameOf(run.type)} now={now} updating={reports.some((r) => r.id === run.id)} />)}
            {reports.filter((r) => !runs.some((run) => run.id === r.id)).map((report) => (
              <li key={report.id} className="relative flex items-center gap-3 border-t border-line px-4 py-3 transition-colors first:border-t-0 hover:bg-raised/50">
                <FileText size={17} className="shrink-0 text-sky" />
                <span className="min-w-0 flex-1">
                  <a href={hrefOf(pid, report.id)} className="block truncate text-[14px] font-medium text-ink after:absolute after:inset-0 hover:text-white"><bdi dir={dirOf(report.title)}>{report.title}</bdi></a>
                  <span className="text-xs text-ink-subtle">{nameOf(report.type)}</span>
                </span>
                <span className="shrink-0 text-xs text-ink-subtle">{ago(report.updatedAt, now)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] surface px-4 py-3">
        <Segmented label={tr('لغة التقرير', 'Report language')} value={options.language} onChange={(language) => set({ language })} options={[{ value: 'ar', label: tr('بالعربي', 'Arabic') }, { value: 'en', label: tr('بالإنكليزي', 'English') }]} />
        <ModelPicker side="bottom" label={tr('موديل التقارير', 'Report model')} model={options.model} effort={options.effort} onModel={(model) => set({ model })} onEffort={(effort) => set({ effort })} />
      </div>

      {catalog.error && !types.length && <Problem error={catalog.error} />}
      {!catalog.error && !types.length && <Waiting />}
      {(shown.some((t) => t.custom) ? [CUSTOM, ...groups] : groups).map((group) => {
        const Icon = ICONS[group.id] ?? FileText;
        return (
          <section key={group.id} aria-label={group.name}>
            <Heading><span className="flex items-center gap-2"><Icon size={17} strokeWidth={1.7} className="text-sky" /> {group.name}</span></Heading>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
              {shown.filter((t) => t.group === group.id).map((type) => (
                <li key={type.id}>
                  <button type="button" onClick={() => setChosen(type)} className="flex h-full w-full flex-col items-start gap-1.5 rounded-[16px] border border-line bg-card/60 p-4 text-start transition-colors hover:border-cerulean hover:bg-sky-night">
                    <span className="text-[14.5px] font-medium text-ink">{type.name}</span>
                    <span className="text-xs leading-relaxed text-ink-subtle">{type.note}</span>
                    {type.standard && <bdi dir="ltr" className="mt-auto pt-1.5 font-mono text-[11px] text-sky">{type.standard}</bdi>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {chosen && (
        <StartReport
          type={chosen}
          busy={runs.some((r) => r.type === chosen.id && isActive(r))}
          onClose={() => setChosen(null)}
          onEdit={() => { setEditing(chosen); setChosen(null); }}
          onStart={async (focus) => {
            const done = await trusted(() => api.startReport(pid, { type: chosen.id, focus, ...options }));
            if (done) setChosen(null);
          }}
        />
      )}
      {editing && <TypeForm type={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </SectionPage>
  );
}

// تقرير ينكتب، أو ينتظر دوره، أو وقف قبل ما ينحفظ
function RunRow({ pid, run, name, now, updating }: { pid: string; run: ReportRun; name: string; now: number; updating: boolean }) {
  const waiting = !!useApp()?.chats.find((c) => c.id === run.id)?.waiting;
  const active = isActive(run);
  const note = waiting ? tr('ينتظر قرارك', 'Waiting for your decision') : run.status === 'running' ? (updating ? tr('المسودة انحفظت، ويكمل عليها', "The draft is saved, and it's still working on it") : tr('يقرا الكود ويكتب', 'Reading the code and writing')) : active ? CHECK_STATUS.queued : run.status === 'error' ? run.error || CHECK_STATUS.error : tr('وقف قبل ما ينحفظ', 'Stopped before it was saved');
  return (
    <li className={`relative flex items-center gap-3 border-t border-line px-4 py-3 transition-colors first:border-t-0 hover:bg-raised/50 ${waiting ? 'bg-rose-night' : ''}`}>
      <Nucleus state={waiting ? 'waiting' : run.status === 'running' ? 'running' : run.status === 'error' ? 'error' : 'idle'} size={18} />
      <span className="min-w-0 flex-1">
        <a href={hrefOf(pid, run.id, true)} className="block truncate text-[14px] font-medium text-ink after:absolute after:inset-0 hover:text-white">{name}</a>
        <span className={`block text-xs wrap-anywhere ${waiting ? 'text-rose-light' : run.status === 'error' ? 'text-danger' : active ? 'text-sky' : 'text-ink-subtle'}`}>{note}</span>
      </span>
      <span className="shrink-0 text-xs text-ink-subtle">{ago(run.startedAt ?? run.at, now)}</span>
      <span className="relative z-[1] shrink-0">
        {active
          ? <IconButton small label={tr(`وقّف ${name}`, `Stop ${name}`)} onClick={() => attempt(api.stopCheck(pid, run.id))}><Square size={13} /></IconButton>
          : <IconButton small label={tr(`شيل ${name} من القائمة`, `Remove ${name} from the list`)} onClick={() => attempt(api.removeReport(pid, run.id))}><Trash2 size={14} /></IconButton>}
      </span>
    </li>
  );
}

function StartReport({ type, busy, onClose, onEdit, onStart }: { type: ReportType; busy: boolean; onClose: () => void; onEdit: () => void; onStart: (focus: string) => Promise<void> }) {
  const [focus, setFocus] = useState('');
  const [starting, setStarting] = useState(false);
  const focusId = useId();
  const start = async () => {
    setStarting(true);
    await onStart(focus);
    setStarting(false);
  };
  return (
    <Dialog title={type.name} note={type.standard ? <>{type.note}. <bdi dir="ltr" className="font-mono text-[11.5px] text-sky">{type.standard}</bdi></> : type.note} onClose={onClose}>
      <div className="min-h-0 space-y-5 overflow-y-auto px-6 pb-6">
        {type.sections.length > 0 && (
          <div>
            <h3 className="mb-2 text-[13px] text-ink-subtle">{tr('شنو بيه', "What's in it")}</h3>
            <ul className="space-y-1.5 text-[13.5px] text-ink-muted">
              {type.sections.map((s, i) => <li key={i} className="flex gap-2.5"><Check size={15} aria-hidden className="mt-1 shrink-0 text-sky" /> {s}</li>)}
            </ul>
          </div>
        )}
        {type.custom && <p dir={dirOf(type.custom.ask)} className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-muted">{type.custom.ask}</p>}
        <div>
          <label htmlFor={focusId} className="mb-1.5 block text-[13px] text-ink-subtle">{tr('تريده يركز على شي؟ (اختياري)', 'Should it focus on something? (optional)')}</label>
          <textarea id={focusId} rows={2} maxLength={2000} dir={dirOf(focus)} value={focus} onChange={(e) => setFocus(e.target.value)} placeholder={tr('مثلًا: الدفع والطلبات بس', 'For example: only payments and orders')} className={`${textInput} resize-y`} />
        </div>
        {type.asks && <p className="text-[12.5px] leading-relaxed text-ink-subtle">{tr('هذا التقرير يحتاج يشغّل أوامر بالمشروع، ويسألك قبل كل أمر.', 'This report needs to run commands in the project, and asks you before each one.')}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy || starting} onClick={start} className={buttons.primary}><FileText size={15} /> {busy ? tr('ينكتب هسه', 'Being written') : tr('اكتب التقرير', 'Write the report')}</button>
          <button type="button" onClick={onClose} className={buttons.ghost}>{tr('رجوع', 'Back')}</button>
          {type.custom && <button type="button" onClick={onEdit} className={`${buttons.ghost} ms-auto`}><PencilLine size={15} />{tr(' عدّل النوع', ' Edit type')}</button>}
        </div>
      </div>
    </Dialog>
  );
}

// ---- نوع يكتبه المستخدم: جديد، أو تعديل ----
function TypeForm({ type, onClose }: { type: ReportType | null; onClose: () => void }) {
  const [name, setName] = useState(type?.name ?? '');
  const [note, setNote] = useState(type?.note ?? '');
  const [ask, setAsk] = useState(type?.custom?.ask ?? '');
  const [sections, setSections] = useState(type?.sections.join('\n') ?? '');
  const [shell, setShell] = useState(type?.asks ?? false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const id = useId();
  const ready = name.trim() && ask.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const done = await attempt(api.saveReportType(type?.id ?? null, { name, note, ask, sections: sections.split('\n').filter((s) => s.trim()), shell }));
    setBusy(false);
    if (done) onClose();
  };
  const label = 'mb-1.5 block text-[13px] text-ink-muted';
  if (removing) {
    return (
      <ConfirmDialog title={tr('تحذف هذا النوع؟', 'Delete this type?')} action={tr('احذفه', 'Delete')} onClose={onClose} onConfirm={() => attempt(api.removeReportType(type!.id))}>
        {tr('ينشال من القائمة بكل المشاريع. التقارير اللي انكتبت بيه تبقى.', "It's removed from the list in all projects. Reports already written with it stay.")}
      </ConfirmDialog>
    );
  }
  return (
    <Dialog title={type ? tr('عدّل النوع', 'Edit type') : tr('نوع تقرير جديد', 'New report type')} note={tr('يبين بكل مشاريعك بجنب الجاهزة. ويمشي بنفس القواعد: يقرا الكود وما يعدّل عليه، وكل كلام بيه من ملفات المشروع.', "It shows up in all your projects next to the ready-made ones, and follows the same rules: it reads the code without changing it, and everything it says comes from the project's files.")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 pb-6">
        <div>
          <label htmlFor={`${id}n`} className={label}>{tr('اسم التقرير', 'Report name')}</label>
          <input id={`${id}n`} data-autofocus autoComplete="off" dir={dirOf(name)} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={tr('تقرير الأداء', 'Performance report')} className={textInput} />
        </div>
        <div>
          <label htmlFor={`${id}a`} className={label}>{tr('شنو تريد بيه؟', 'What do you want in it?')}</label>
          <textarea id={`${id}a`} dir={dirOf(ask)} rows={5} value={ask} maxLength={8000} onChange={(e) => setAsk(e.target.value)} placeholder={tr('دوّر على الاستعلامات البطيئة والشغل المكرر، واشرح كل واحد وشلون ينحل، وارسم مخطط لأبطأ طلب.', 'Look for slow queries and repeated work, explain each one and how to fix it, and draw a diagram of the slowest request.')} className={textInput} />
        </div>
        <div>
          <label htmlFor={`${id}s`} className={label}>{tr('الأقسام، كل قسم بسطر (اختياري)', 'Sections, one per line (optional)')}</label>
          <textarea id={`${id}s`} dir={dirOf(sections)} rows={4} value={sections} maxLength={2400} onChange={(e) => setSections(e.target.value)} placeholder={tr('الخلاصة\nأبطأ العمليات\nالحلول بالأولوية', `Summary
Slowest operations
Fixes by priority`)} className={textInput} />
        </div>
        <div>
          <label htmlFor={`${id}d`} className={label}>{tr('وصف قصير يبين بالبطاقة (اختياري)', 'Short description for the card (optional)')}</label>
          <input id={`${id}d`} autoComplete="off" dir={dirOf(note)} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={textInput} />
        </div>
        <div className="-mx-2.5"><Switch checked={shell} onChange={setShell} note={tr('مثل تشغيل الاختبارات أو القياس. كل أمر يسألك أول.', 'Such as running tests or measurements. It asks you before every command.')}>{tr('يكدر يطلب تشغيل أوامر', 'Can ask to run commands')}</Switch></div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!ready || busy} className={buttons.solid}>{tr('احفظه', 'Save')}</button>
          <button type="button" onClick={onClose} className={buttons.ghost}>{tr('رجوع', 'Back')}</button>
          {type && <button type="button" onClick={() => setRemoving(true)} className={`${buttons.danger} ms-auto`}><Trash2 size={15} />{tr(' احذف النوع', ' Delete type')}</button>}
        </div>
      </form>
    </Dialog>
  );
}

// ---- تقرير واحد: نصه، أو جلسته إذا بعده ما انكتب ----
export function ReportPage({ project, id, session }: { project: Project; id: string; session: boolean }) {
  const pid = project.id;
  const list = useQuery<ReportList>(urls.reports(pid));
  const types = useQuery<Catalog>(urls.catalog).data?.reports.types;
  const report = list.data?.reports.find((r) => r.id === id);
  const run = list.data?.runs.find((r) => r.id === id);
  const name = types?.find((t) => t.id === (report ?? run)?.type)?.name ?? tr('تقرير', 'Report');

  if (!list.data) return <SectionPage icon={FileText} title={<Crumb href={hrefOf(pid)} parent={tr('التقارير', 'Reports')}>…</Crumb>}>{list.error ? <Problem error={list.error} /> : <Waiting />}</SectionPage>;
  if (report && !session) return <Document pid={pid} report={report} name={name} active={!!run && isActive(run)} />;
  return (
    <ChatView
      project={project}
      cid={id}
      isNew={false}
      title={(
        <span className="flex min-w-0 items-center gap-3">
          <Crumb href={hrefOf(pid)} parent={tr('التقارير', 'Reports')}>{name}</Crumb>
          {report && <a href={hrefOf(pid, id)} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-sky hover:text-sky-light"><FileText size={14} />{tr(' افتح التقرير', ' Open the report')}</a>}
        </span>
      )}
      hero={<p className="text-center text-sm text-ink-subtle">{run?.status === 'queued' ? tr('ينتظر دوره: جلستين تشتغل بنفس الوقت، والباقي بعدها.', 'Waiting its turn: two sessions run at a time, and the rest follow.') : tr('ما بدا بعد.', "Hasn't started yet.")}</p>}
    />
  );
}

function Document({ pid, report, name, active }: { pid: string; report: Report; name: string; active: boolean }) {
  const { data, error } = useQuery<ReportDocument>(urls.report(pid, report.id));
  const now = useNow();
  const files = useFiles();
  const [removing, setRemoving] = useState(false);

  const download = () => {
    const url = URL.createObjectURL(new Blob([data!.markdown], { type: 'text/markdown' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: data!.fileName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // عنوان الصفحة يصير اسم ملف الـ PDF
  const print = () => {
    const before = document.title;
    document.title = report.title;
    window.addEventListener('afterprint', () => { document.title = before; }, { once: true });
    window.print();
  };
  const keep = async () => {
    const done = await attempt(api.exportReport(pid, report.id));
    if (!done) return;
    toast(tr(`انحفظ بالمشروع: ${done.path}`, `Saved in the project: ${done.path}`), 'info');
    files?.open({ path: done.path });
  };
  const repair = useCallback((code: string, why: string) => {
    replaceDraft(report.id, tr(`هذا المخطط بالتقرير ما ينرسم. صلّحه واحفظ التقرير من جديد.\n\n\`\`\`\n${why}\n\`\`\`\n\n\`\`\`mermaid\n${code}\n\`\`\``, `This diagram in the report can't be drawn. Fix it and save the report again.\n\n\`\`\`\n${why}\n\`\`\`\n\n\`\`\`mermaid\n${code}\n\`\`\``));
    go({ page: 'project', pid, section: 'reports', item: report.id, session: true });
  }, [pid, report.id]);

  return (
    <SectionPage icon={FileText} title={<Crumb href={hrefOf(pid)} parent={tr('التقارير', 'Reports')}>{name}</Crumb>}>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" disabled={!data} onClick={print} className={buttons.solid}><Printer size={15} />{tr(' اطبع أو PDF', ' Print or PDF')}</button>
        <button type="button" disabled={!data} onClick={download} className={buttons.outline}><Download size={15} />{tr(' نزّله', ' Download')}</button>
        <button type="button" disabled={!data} onClick={keep} title={tr('نسخة بمجلد docs/reports', 'A copy in the docs/reports folder')} className={buttons.outline}><FolderDown size={15} />{tr(' احفظه بالمشروع', ' Save to project')}</button>
        <a href={hrefOf(pid, report.id, true)} className={buttons.ghost}><MessageSquareText size={15} />{tr(' اطلب تعديل', ' Ask for a change')}</a>
        <span className="ms-auto flex items-center gap-2 text-xs text-ink-subtle">
          {active && <span className="inline-flex items-center gap-1.5 text-sky"><Nucleus state="running" size={14} />{tr(' بعده يكمل', ' Still working')}</span>}
          {ago(report.updatedAt, now)}
          <IconButton small label={tr('احذف التقرير', 'Delete report')} onClick={() => setRemoving(true)}><Trash2 size={14} /></IconButton>
        </span>
      </div>
      {error && !data && <Problem error={error} />}
      {!error && !data && <Waiting />}
      {data && (
        <RepairContext value={repair}>
          <article lang={report.language} dir={report.language === 'ar' ? 'rtl' : 'ltr'} className="report-doc rounded-[18px] surface px-5 py-6 sm:px-9 sm:py-8"><Markdown text={data.markdown} /></article>
        </RepairContext>
      )}
      <p className="text-xs leading-relaxed text-ink-subtle print:hidden">{tr('كتبه Claude من قراية الكود، فراجعه قبل ما تعتمد عليه أو تنشره. البنية على نمط المعيار، وهذا مو شهادة مطابقة إله.', "Claude wrote this from reading the code, so review it before you rely on it or publish it. The structure follows the standard, but this isn't a certificate of compliance with it.")}</p>
      {removing && (
        <ConfirmDialog
          title={tr('تحذف التقرير؟', 'Delete the report?')}
          action={tr('احذفه', 'Delete')}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            if (await attempt(api.removeReport(pid, report.id))) go({ page: 'project', pid, section: 'reports' }, { replace: true });
          }}
        >
          {tr('ينحذف التقرير وجلسته. النسخة المحفوظة بالمشروع، إذا أكو، تبقى.', 'The report and its session are deleted. The copy saved in the project, if there is one, stays.')}
        </ConfirmDialog>
      )}
    </SectionPage>
  );
}
