// أول شاشة بالمشروع: شنو وضعه هسه، وشنو بيه، ومنين تبدي. مربع الكتابة تحتها ثابت
import { CircleAlert, Gauge, GitBranch, Play, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { AgentBot } from '../AgentBot';
import { Astrolabe } from './Astrolabe';
import { urls } from './client';
import { dirOf } from './direction';
import { FileTree } from './FileTree';
import { NOUNS, ago, count, tokens } from './format';
import { Forward } from './Forward';
import { isUrgent, issuesOf } from './issueList';
import { SeverityMark } from './IssuesView';
import { DIR, tr } from './lang';
import { useLayout } from './layout';
import { KindSwitch, Starters } from './NewSession';
import { buttons, useNow } from './parts';
import { useQuery } from './query';
import { formatRoute, type Section } from './route';
import { Heading } from './Section';
import { spent } from './spending';
import type { Changes, CheckRun, IssueList, Project, RunList, UsageReport } from './types';
import { useFix } from './useFix';

const URGENT = 3;

const EXISTING = [
  { title: tr('اشرحلي المشروع', 'Explain the project'), text: tr('اشرحلي هذا المشروع: شنو يسوي، وشلون مرتب، ومنين يبدي التشغيل. وبالأخير أهم الملفات اللي لازم أعرفها.', "Explain this project to me: what it does, how it's organized, and where it starts running. End with the most important files I should know.") },
  { title: tr('ضيف ميزة', 'Add a feature'), text: tr('أريد أضيف [اكتب الميزة]. اقرا الكود القريب منها أول، واتبع نفس أسلوبه، وبالأخير شغّل الاختبارات.', 'I want to add [describe the feature]. Read the code around it first, follow the same style, and run the tests at the end.') },
  { title: tr('صلّح الاختبارات', 'Fix the tests'), text: tr('شغّل اختبارات المشروع. إذا أكو فاشل، اعرف السبب وصلّحه بالكود، وبعدها شغّلها من جديد.', "Run the project's tests. If any fail, find the cause and fix it in the code, then run them again.") },
  { title: tr('اكتب README', 'Write a README'), text: tr('اكتب README لهذا المشروع: شنو هو، وشلون ينصب ويشتغل، وشلون مرتبة ملفاته. تأكد من كل أمر قبل ما تكتبه.', 'Write a README for this project: what it is, how to install and run it, and how its files are organized. Check every command before you write it down.') },
];
const EMPTY = [
  { title: tr('موقع صفحة وحدة', 'One-page website'), text: tr('سوّيلي موقع صفحة وحدة لـ [اكتب شنو هو]: عنوان قوي، وشرح، وطريقة تواصل. HTML و CSS بدون مكتبات، ويشتغل زين على الموبايل.', 'Build me a one-page website for [what it is]: a strong headline, an explanation, and a way to get in touch. HTML and CSS with no libraries, and it should work well on a phone.') },
  { title: tr('برنامج صغير', 'Small program'), text: tr('سوّيلي برنامج [اكتب شنو يسوي]. قبل ما تبدي اسألني عن أي شي مو واضح.', "Build me a program that [what it does]. Before you start, ask me about anything that isn't clear.") },
  { title: tr('اقتراح وخطة', 'Proposal and plan'), text: tr('أريد أسوي [اكتب الفكرة]. اقترحلي أنسب طريقة وأدوات، واكتب خطة قصيرة قبل أي كود.', 'I want to build [the idea]. Suggest the best approach and tools, and write a short plan before any code.') },
  { title: tr('لعبة بسيطة', 'Simple game'), text: tr('سوّيلي لعبة متصفح بسيطة: [اكتب الفكرة]. ملف HTML واحد، وتنلعب بالماوس وباللمس.', 'Build me a simple browser game: [the idea]. One HTML file, playable with mouse and touch.') },
];

// قيمة الخانة وكلامها الصغير. بدون value: البيانات بعدها ما وصلت
function checkCell(runs: CheckRun[] | undefined, now: number): { value?: string; note: string } {
  if (!runs) return { note: '' };
  const active = runs.filter((r) => r.status === 'running' || r.status === 'queued').length;
  if (active) return { value: tr('يفحص هسه', 'Checking now'), note: count(active, NOUNS.check) };
  const last = runs.find((r) => r.status === 'done' && r.check !== 'verify');
  if (!last) return { value: tr('ما صار', 'None yet'), note: tr('أمان، وأخطاء، وتصميم', 'Security, bugs and design') };
  return { value: ago(last.endedAt ?? last.at, now), note: last.found ? tr(`لكى ${count(last.found, NOUNS.issue)}`, `Found ${count(last.found, NOUNS.issue)}`) : tr('ما لكى شي جديد', 'Found nothing new') };
}

function runCell(run: RunList | undefined): { value?: string; note: string; tone?: string } {
  if (!run) return { note: '' };
  const on = run.runs.filter((r) => r.status === 'running');
  if (on.length) return { value: tr('شغال', 'Running'), note: on.map((r) => r.name).join(tr('، ', ', ')), tone: 'text-sky' };
  return { value: tr('واقف', 'Stopped'), note: run.commands.length ? tr(`${count(run.commands.length, NOUNS.command)} جاهز`, `${count(run.commands.length, NOUNS.command)} ready`) : tr('شغّله وتنكشف أخطاؤه', 'Run it, and its errors show up') };
}

export function Overview({ project, changes, draftKey }: { project: Project; changes?: Changes; draftKey: string }) {
  const pid = project.id;
  const now = useNow();
  const { showChanges, changes: changed } = useLayout();
  const { fix, busy } = useFix(project);
  const issues = useQuery<IssueList>(urls.issues(pid)).data;
  const checks = useQuery<{ runs: CheckRun[] }>(urls.checks(pid)).data?.runs;
  const run = useQuery<RunList>(urls.run(pid)).data;
  const usage = useQuery<UsageReport>(urls.usage(pid, 7)).data;
  const urgent = issuesOf(issues?.issues ?? [], 'open', null).filter((i) => isUrgent(i) && i.status === 'open');
  return (
    <div className="@container animate-screen space-y-7">
      <header className="flex items-center gap-5">
        <span className="relative -my-3 flex size-[132px] shrink-0 items-center justify-center @max-[520px]:hidden"><Astrolabe className="absolute inset-0 size-full" /><AgentBot state="idle" size={92} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-balance font-kufi text-[clamp(26px,5cqw,36px)] font-semibold leading-[1.4] text-white">{tr('شنو نسوي بـ ', 'What should we do in ')}<bdi>{project.name}</bdi>{tr('؟', '?')}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-ink-subtle">
            {project.stack.length > 0 && <bdi dir="ltr">{project.stack.slice(0, 5).join(' · ')}</bdi>}
            {project.branch && <span className="flex items-center gap-1.5"><GitBranch size={12} /><bdi dir="ltr" className="font-mono">{project.branch}</bdi></span>}
            {!!changed && <button type="button" onClick={showChanges} className="text-sky hover:text-sky-light">{count(changed, NOUNS.file)}{tr(' متغيّر', ' changed')}</button>}
          </p>
        </div>
      </header>

      <ul aria-label={tr('وضع المشروع', 'Project status')} className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line @[560px]:grid-cols-4">
        <Cell pid={pid} section="issues" icon={CircleAlert} label={tr('المشاكل المفتوحة', 'Open issues')} value={issues?.counts.open} tone={issues?.counts.urgent ? 'text-danger' : ''} note={issues && (issues.counts.urgent ? tr(`${issues.counts.urgent} مستعجلة`, `${issues.counts.urgent} urgent`) : tr('ما في مستعجل', 'Nothing urgent'))} />
        <Cell pid={pid} section="checks" icon={ShieldCheck} label={tr('آخر فحص', 'Last check')} {...checkCell(checks, now)} />
        <Cell pid={pid} section="run" icon={Play} label={tr('التشغيل', 'Run')} {...runCell(run)} />
        <Cell pid={pid} section="usage" icon={Gauge} label={tr('التوكنز اليوم', 'Tokens today')} value={usage && tokens(spent(usage.today))} note={usage && <><bdi dir="ltr">{tokens(usage.days.reduce((sum, d) => sum + spent(d), 0))}</bdi>{tr(' بآخر 7 أيام', ' in 7 days')}</>}>
          {usage && <Week days={usage.days.map(spent)} />}
        </Cell>
      </ul>

      <section aria-label={tr('ابدي مهمة', 'Start a task')} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Heading>{tr('ابدي مهمة', 'Start a task')}</Heading>
          <KindSwitch pid={pid} value="chat" className="w-[230px]" />
        </div>
        <Starters list={project.blank ? EMPTY : EXISTING} draftKey={draftKey} />
      </section>

      <div className={`grid gap-x-6 gap-y-7 ${urgent.length ? '@[640px]:grid-cols-2' : ''}`}>
      {urgent.length > 0 && (
        <section aria-label={tr('مستعجل', 'Urgent')} className="min-w-0">
          <Heading aside={<a href={formatRoute({ page: 'project', pid, section: 'issues' })} className="flex items-center gap-1 text-xs text-sky hover:text-sky-light">{tr('كل المشاكل ', 'All issues ')}<Forward size={13} /></a>}>{tr('مستعجل', 'Urgent')}</Heading>
          <ul className="divide-y divide-line rounded-[18px] surface">
            {urgent.slice(0, URGENT).map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-1.5 pe-2 ps-4">
                <SeverityMark severity={i.severity} />
                <a href={formatRoute({ page: 'project', pid, section: 'issues', item: String(i.id) })} dir={dirOf(i.title)} className="min-w-0 flex-1 truncate text-page text-[13.5px] text-ink hover:text-sky-light">{i.title}</a>
                <button type="button" disabled={busy} onClick={() => fix([i.id])} className={`${buttons.ghost} !text-sky`}><Sparkles size={14} />{tr(' صلّحها', ' Fix')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

        <section aria-label={tr('محتوى المشروع', 'Project contents')} className="min-w-0">
          <Heading>{tr('محتوى المشروع', 'Project contents')}</Heading>
          <div className="flex h-[316px] flex-col rounded-[18px] surface pt-3"><FileTree pid={pid} changes={changes} draftKey={draftKey} /></div>
        </section>
      </div>
    </div>
  );
}

// آخر 7 أيام بأعمدة صغيرة. الرقم مكتوب يمها، والتفاصيل بقسم الصرف
function Week({ days }: { days: number[] }) {
  const most = Math.max(...days, 1);
  return (
    <span aria-hidden dir={DIR} className="absolute bottom-3.5 end-4 flex h-8 items-end gap-[3px]">
      {days.map((n, i) => <span key={i} className={`w-[5px] rounded-t-[2px] ${i === days.length - 1 ? 'bg-sky' : 'bg-cerulean/60'}`} style={{ height: `${Math.max(6, (n / most) * 100)}%` }} />)}
    </span>
  );
}

function Cell({ pid, section, icon: Icon, label, value, note, tone, children }: { children?: ReactNode; pid: string; section: Section; icon: LucideIcon; label: string; value?: ReactNode; note: ReactNode; tone?: string }) {
  return (
    <li className="min-w-0">
      <a href={formatRoute({ page: 'project', pid, section })} className="relative block h-full bg-card px-4 py-3.5 transition-colors hover:bg-raised">
        <span className="flex items-center gap-1.5 text-xs text-ink-subtle"><Icon size={13} className="shrink-0" /> <span className="truncate">{label}</span></span>
        <span className={`mt-1 block truncate font-figure text-[20px] font-semibold leading-9 tabular-nums ${tone || 'text-ink'}`}>{value ?? '…'}</span>
        <span className="block truncate text-xs text-ink-subtle">{note}</span>
        {children}
      </a>
    </li>
  );
}
