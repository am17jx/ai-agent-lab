// المهارات: تعليمات جاهزة يستخدمها Claude لما تنفع، أو تستدعيها أنت. نعرض كل اللي يشوفه بهذا المشروع ومنين جاي
import { CornerUpLeft, FileText, GraduationCap, Plus, Search, ShieldAlert } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { api, urls } from './client';
import { withCommand } from './completions';
import { dirOf } from './direction';
import { readDraft, replaceDraft } from './drafts';
import { FilesContext, useFiles } from './files';
import { NOUNS, count } from './format';
import { tr } from './lang';
import { useLayout } from './layout';
import { Markdown } from './Markdown';
import { Dialog, Segmented, Toggle, attempt, buttons, textInput } from './parts';
import { invalidate, useQuery } from './query';
import { formatRoute, go } from './route';
import { Blank, Crumb, Heading, Problem, SectionPage, Waiting } from './Section';
import { SOURCES, findSkills, skillName } from './skillList';
import type { Project, Skill, SkillDetails, SkillList, SkillSource } from './types';

const ORDER = Object.keys(SOURCES) as SkillSource[];
const hrefOf = (pid: string, id?: string) => formatRoute({ page: 'project', pid, section: 'skills', item: id });

// ينكتب بمربع مهمة جديدة، والمستخدم يكمل ويرسل
function startTask(pid: string, change: (draft: string) => string) {
  const key = `new:${pid}`;
  replaceDraft(key, change(readDraft(key)));
  go({ page: 'project', pid });
}

async function setOn(pid: string, skill: Skill, on: boolean) {
  await attempt(api.setSkill(pid, skill.id, on));
  invalidate((key) => key.startsWith(urls.skills(pid)));
}

export function SkillsView({ project }: { project: Project }) {
  const pid = project.id;
  const { data, error } = useQuery<SkillList>(urls.skills(pid));
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SkillSource | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const { askTrust } = useLayout();

  const skills = data?.skills ?? [];
  const present = ORDER.filter((s) => skills.some((x) => x.source === s));
  const chosen = source !== 'all' && present.includes(source) ? source : 'all';
  const found = findSkills(skills, query);
  const groups = present.filter((s) => chosen === 'all' || s === chosen).map((s) => ({ source: s, list: found.filter((x) => x.source === s) })).filter((g) => g.list.length);

  return (
    <SectionPage
      icon={GraduationCap}
      title={tr('المهارات', 'Skills')}
      note={tr('المهارة تعليمات جاهزة لنوع شغل. Claude يستخدمها لوحده لما تنفع، أو تستدعيها أنت بـ / واسمها بأول الرسالة.', 'A skill is a set of ready instructions for one kind of work. Claude uses it by itself when it helps, or you call it with / and its name at the start of a message.')}
      actions={<button type="button" onClick={() => setAdding(true)} className={buttons.solid}><Plus size={15} />{tr(' مهارة جديدة', ' New skill')}</button>}
    >
      {data && !data.loaded && present.includes('project') && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] border border-neon-rose/40 bg-rose-night px-4 py-3 text-[13.5px] leading-relaxed">
          <ShieldAlert size={18} className="shrink-0 text-rose-light" />
          <p className="min-w-0 flex-1 basis-60">{tr('مهارات المشروع ما يشوفها Claude قبل ما توافق على إعدادات المشروع.', "Claude can't see project skills until you approve the project's settings.")}</p>
          <button type="button" onClick={() => askTrust()} className={buttons.outline}>{tr('راجع الإعدادات', 'Review settings')}</button>
        </div>
      )}

      {error && !data && <Problem error={error} />}
      {!error && !data && <Waiting />}
      {data && !skills.length && <Blank icon={GraduationCap} title={tr('ما عندك مهارات بعد', 'You have no skills yet')}>{tr('سوّي وحدة لأي شغل تعيد شرحه كل مرة، مثل طريقة كتابة الكود أو خطوات النشر.', 'Make one for any work you explain again every time, such as how you write code or the steps to deploy.')}</Blank>}
      {skills.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-0 flex-1 basis-56">
            <Search size={15} aria-hidden className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-subtle" />
            <input type="search" aria-label={tr('دوّر بالمهارات', 'Search skills')} placeholder={tr(`دوّر بـ ${count(skills.length, NOUNS.skill)}`, `Search ${count(skills.length, NOUNS.skill)}`)} dir={dirOf(query)} value={query} onChange={(e) => setQuery(e.target.value)} className={`${textInput} !ps-10`} />
          </label>
          {present.length > 1 && (
            <Segmented
              label={tr('منين المهارة', 'Where the skill comes from')}
              className="max-w-full overflow-x-auto"
              value={chosen}
              onChange={setSource}
              options={[{ value: 'all' as const, label: tr('الكل', 'All') }, ...present.map((s) => ({ value: s, label: SOURCES[s].name }))]}
            />
          )}
        </div>
      )}
      {skills.length > 0 && !groups.length && <p role="status" className="py-8 text-center text-sm text-ink-subtle">{tr('ما لكينا مهارة بهذا الوصف.', 'We found no skill matching this.')}</p>}

      {groups.map((group) => (
        <section key={group.source} aria-label={SOURCES[group.source].name}>
          <Heading aside={<span className="text-xs tabular-nums text-ink-subtle">{count(group.list.length, NOUNS.skill)}</span>}>{SOURCES[group.source].name}</Heading>
          <p className="-mt-2 mb-3 text-[12.5px] text-ink-subtle">{SOURCES[group.source].note}</p>
          <ul className="overflow-hidden rounded-[18px] surface">
            {group.list.map((skill) => <Row key={skill.id} pid={pid} skill={skill} />)}
          </ul>
        </section>
      ))}
      {adding && <AddSkill project={project} onClose={() => setAdding(false)} />}
    </SectionPage>
  );
}

function Row({ pid, skill }: { pid: string; skill: Skill }) {
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line px-4 py-3 transition-colors first:border-t-0 hover:bg-raised/50">
      <div className={`min-w-0 flex-1 basis-64 ${skill.on ? '' : 'opacity-55'}`}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {/* السطر كله يفتح المهارة، والأزرار فوكاه */}
          <a href={hrefOf(pid, skill.id)} className="min-w-0 text-[14px] font-medium text-ink after:absolute after:inset-0 hover:text-white"><bdi dir="ltr" className="wrap-anywhere">{skillName(skill)}</bdi></a>
          <Marks skill={skill} />
        </div>
        <p dir={dirOf(skill.description)} title={skill.description} className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-ink-subtle">{skill.description || tr('بدون وصف', 'No description')}</p>
      </div>
      <Actions pid={pid} skill={skill} />
    </li>
  );
}

const Mark = ({ children, title }: { children: ReactNode; title: string }) => <span title={title} className="rounded-full border border-line-strong px-2 text-[11px] leading-5 text-ink-muted">{children}</span>;

const Marks = ({ skill }: { skill: Skill }) => (
  <>
    {!skill.on && <Mark title={tr('Claude ما يشوفها بهذا المشروع', "Claude doesn't see it in this project")}>{tr('مطفية', 'Off')}</Mark>}
    {!skill.auto && <Mark title={tr('ما تشتغل إلا إذا استدعيتها', 'It works only when you call it')}>{tr('بطلبك بس', 'Only when asked')}</Mark>}
    {!skill.command && <Mark title={tr('ما تنكتب بـ /، وClaude يقرر متى يحتاجها', "It can't be typed with /, and Claude decides when it needs it")}>{tr('Claude يستخدمها لوحده', 'Claude uses it by itself')}</Mark>}
  </>
);

function Actions({ pid, skill }: { pid: string; skill: Skill }) {
  const [busy, setBusy] = useState(false);
  const toggle = async (on: boolean) => {
    setBusy(true);
    await setOn(pid, skill, on);
    setBusy(false);
  };
  return (
    <div className="relative z-[1] ms-auto flex items-center gap-3">
      {skill.command && skill.on && (
        <button type="button" title={tr('تنكتب بمهمة جديدة، وأنت تكمل وترسل', "It's written into a new task, and you finish it and send")} onClick={() => startTask(pid, (draft) => withCommand(draft, skill.command!))} className={`${buttons.ghost} !px-2.5 !py-1 !text-sky`}><CornerUpLeft size={14} />{tr(' استخدمها', ' Use it')}</button>
      )}
      {skill.switchable && <Toggle label={tr(`${skillName(skill)} شغالة بهذا المشروع`, `${skillName(skill)} on in this project`)} checked={skill.on} disabled={busy} onChange={toggle} />}
    </div>
  );
}

// ---- مهارة وحدة ----
export function SkillPage({ project, id }: { project: Project; id: string }) {
  const pid = project.id;
  const { data: skill, error } = useQuery<SkillDetails>(urls.skill(pid, id));
  const files = useFiles();
  return (
    <SectionPage icon={GraduationCap} title={<Crumb href={hrefOf(pid)} parent={tr('المهارات', 'Skills')}>{skill ? <bdi dir="ltr">{skillName(skill)}</bdi> : '…'}</Crumb>}>
      {error && !skill && <Problem error={error} />}
      {!error && !skill && <Waiting />}
      {skill && (
        <>
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <h1 className="min-w-0 text-[21px] font-semibold leading-normal text-white"><bdi dir="ltr" className="wrap-anywhere">{skillName(skill)}</bdi></h1>
              <span className="flex flex-wrap items-center gap-2"><Mark title={SOURCES[skill.source].note}>{SOURCES[skill.source].name}</Mark><Marks skill={skill} /></span>
              <Actions pid={pid} skill={skill} />
            </div>
            {skill.description && <p dir={dirOf(skill.description)} className="text-[13.5px] leading-[1.9] text-ink-muted">{skill.description}</p>}
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-subtle">
              {skill.path && files
                ? <button type="button" onClick={() => files.open({ path: skill.path! })} className="inline-flex items-center gap-1.5 text-sky hover:text-sky-light"><FileText size={13} />{tr(' افتح الملف', ' Open file')}</button>
                : <bdi dir="ltr" className="font-mono wrap-anywhere">{skill.location}</bdi>}
              {skill.hint && <span>{tr('تكتب بعدها: ', 'After it, write: ')}<bdi dir="ltr" className="font-mono">{skill.hint}</bdi></span>}
            </p>
          </header>
          <section aria-label={tr('التعليمات', 'Instructions')}>
            <Heading>{tr('التعليمات اللي يقراها Claude', 'The instructions Claude reads')}</Heading>
            {/* المسارات هنا تخص مجلد المهارة، مو المشروع: ما تنفتح كملفاته */}
            <div className="rounded-[18px] surface px-5 py-4"><FilesContext value={null}><Markdown text={skill.body || tr('الملف بيه وصف بس، وما بيه تعليمات.', 'The file has only a description and no instructions.')} className="text-sm" /></FilesContext></div>
          </section>
          {skill.files.length > 0 && (
            <section aria-label={tr('ملفات المهارة', 'Skill files')}>
              <Heading>{tr('ملفات وياها', 'Files with it')}</Heading>
              <ul className="space-y-1 rounded-[18px] surface px-5 py-4">{skill.files.map((f) => <li key={f} dir="ltr" className="font-mono text-[12.5px] text-ink-muted wrap-anywhere">{f}</li>)}</ul>
            </section>
          )}
        </>
      )}
    </SectionPage>
  );
}

// ---- مهارة جديدة ----
const ASK = tr('سوّي مهارة جديدة لهذا المشروع بملف .claude/skills/<الاسم>/SKILL.md، وبأول الملف name و description يوضح متى تنفع. شغلتها: ', "Create a new skill for this project in .claude/skills/<name>/SKILL.md, with a name and a description at the top that say when it's useful. Its job: ");
const toName = (text: string) => text.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').replace(/^-/, '');

function AddSkill({ project, onClose }: { project: Project; onClose: () => void }) {
  const pid = project.id;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [scope, setScope] = useState<'project' | 'user'>('project');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const ready = /[a-z0-9]$/.test(name) && description.trim() && body.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const made = await attempt(api.createSkill(pid, { name, description, body, scope }));
    setBusy(false);
    if (!made) return;
    invalidate((key) => key.startsWith(urls.skills(pid)));
    onClose();
    go({ page: 'project', pid, section: 'skills', item: made.id });
  };
  const label = 'mb-1.5 block text-[13px] text-ink-muted';
  return (
    <Dialog title={tr('مهارة جديدة', 'New skill')} note={tr('اشرح الشغل مرة وحدة، وClaude يمشي عليه كل ما يحتاجه.', 'Explain the work once, and Claude follows it whenever it needs to.')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 pb-6">
        <div>
          <label htmlFor={`${id}n`} className={label}>{tr('الاسم (بالإنكليزي)', 'Name (in English letters)')}</label>
          <input id={`${id}n`} data-autofocus dir="ltr" autoComplete="off" spellCheck={false} value={name} maxLength={64} onChange={(e) => setName(toName(e.target.value))} placeholder="api-style" className={`${textInput} font-mono`} />
        </div>
        <div>
          <label htmlFor={`${id}d`} className={label}>{tr('متى تنفع؟ على هذا الوصف Claude يقرر يستخدمها', 'When is it useful? Claude decides whether to use it from this description')}</label>
          <textarea id={`${id}d`} dir={dirOf(description)} rows={2} value={description} maxLength={1024} onChange={(e) => setDescription(e.target.value)} placeholder={tr('لما ينضاف مسار جديد بالـ API أو يتغير واحد موجود', 'When a new API route is added or an existing one changes')} className={textInput} />
        </div>
        <div>
          <label htmlFor={`${id}b`} className={label}>{tr('التعليمات', 'Instructions')}</label>
          <textarea id={`${id}b`} dir={dirOf(body)} rows={7} value={body} maxLength={50_000} onChange={(e) => setBody(e.target.value)} placeholder={tr('كل مسار إله اختبار.\nالأخطاء ترجع JSON بيها code و error.', `Every route has a test.
Errors return JSON with code and error.`)} className={textInput} />
        </div>
        <Segmented
          label={tr('وين تشتغل', 'Where it works')}
          value={scope}
          onChange={setScope}
          options={[{ value: 'project', label: tr('بهذا المشروع', 'In this project'), title: tr('تنحفظ بملفات المشروع وتروح وياه', "Saved with the project's files and travels with them") }, { value: 'user', label: tr('بكل مشاريعي', 'In all my projects'), title: tr('تنحفظ بمجلد Claude على هذا الجهاز', 'Saved in the Claude folder on this computer') }]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!ready || busy} className={buttons.solid}>{tr('احفظها', 'Save')}</button>
          <button type="button" onClick={() => startTask(pid, () => ASK)} className={buttons.ghost}>{tr('خلي Claude يكتبها', 'Let Claude write it')}</button>
        </div>
      </form>
    </Dialog>
  );
}
