// فريق جديد: الهدف، وكم عضو، وأي موديل لكل واحد
import { useCallback, useMemo, useState } from 'react';
import { api, urls } from './client';
import { BudgetPicker } from './Budget';
import { Composer, type OutgoingMessage } from './Composer';
import { IsolationToggle, useIsolation } from './Isolation';
import { tr } from './lang';
import { Hero, KindSwitch, Starters } from './NewSession';
import { Orbit, type Satellite } from './Orbit';
import { Segmented, toast } from './parts';
import { ModePicker, ModelPicker, TEAM_MODES, useInfo } from './Pickers';
import { invalidate, useQuery } from './query';
import { go } from './route';
import { StaffPicker, staffModel, staffName, staffNote, withoutCodex } from './StaffPicker';
import { useStored } from './storage';
import { engineOf, usableModel } from './text';
import { TopBar } from './TopBar';
import type { Catalog, Project, StaffPick, TeamSettings } from './types';
import { useTrusted } from './useTrusted';

const DEFAULTS: TeamSettings = { model: 'default', memberModel: 'default', effort: null, mode: 'acceptEdits', size: 3 };
const NO_STAFF: StaffPick[] = [];
const SIZES = ['1', '2', '3', '4', '5'] as const;

const EXISTING = [
  { title: tr('ميزة كاملة', 'A complete feature'), text: tr('سوّوا ميزة [اكتبها]: قسموها على أجزاء، وكل واحد ياخذ جزء وملفاته، وواحد يكتب الاختبارات. وبالأخير شغّلوا الاختبارات كلها.', 'Build [describe the feature]: split it into parts, each of you takes a part and its files, and one writes the tests. Run all the tests at the end.') },
  { title: tr('مراجعة من كل زاوية', 'A review from every angle'), text: tr('راجعوا المشروع، كل واحد من زاوية: الأمان، والأداء، وسهولة الصيانة. ما تغيّرون أي ملف. وبالأخير تقرير واحد بالأهم أول، وية مكان كل ملاحظة.', "Review the project, each of you from one angle: security, performance and maintainability. Don't change any file. End with one report, most important first, with the location of every finding.") },
  { title: tr('اختبارات للي ناقص', "Tests for what's missing"), text: tr('اعرفوا الأجزاء المهمة اللي ما عليها اختبارات، وكل واحد ياخذ جزء ويكتب اختباراته. إذا طلع خطأ بالكود، صلّحوه واذكروه.', 'Find the important parts that have no tests, and each of you takes a part and writes its tests. If a bug turns up in the code, fix it and mention it.') },
  { title: tr('سبب مشكلة صعبة', 'The cause of a hard problem'), text: tr('عندنا مشكلة: [اكتبها]. كل واحد يفحص احتمال مختلف ويدوّر على دليل ضده، وتناقشوا بينكم لحد ما تتأكدون من السبب. بعدها صلّحوه.', "We have a problem: [describe it]. Each of you examines a different possibility and looks for evidence against it. Discuss it together until you're sure of the cause, then fix it.") },
];
const EMPTY = [
  { title: tr('موقع كامل', 'A complete website'), text: tr('سوّوا موقع لـ [اكتب شنو هو]: واحد للتصميم والصفحات، وواحد للمحتوى، وواحد يفحصه على الموبايل ويصلّح. HTML و CSS و JS بدون مكتبات.', 'Build a website for [what it is]: one does the design and pages, one does the content, and one checks it on a phone and fixes it. HTML, CSS and JS with no libraries.') },
  { title: tr('تطبيق بواجهة وسيرفر', 'An app with a front end and a server'), text: tr('سوّوا تطبيق [اكتب شنو يسوي]. اتفقوا أول على شكل الـ API، وبعدها واحد للواجهة، وواحد للسيرفر، وواحد للاختبارات.', 'Build an app that [what it does]. Agree on the shape of the API first, then one takes the front end, one takes the server, and one takes the tests.') },
];

export function TeamStart({ project }: { project: Project }) {
  const pid = project.id;
  const trusted = useTrusted(project);
  const isolation = useIsolation(pid);
  const [saved, setSaved] = useStored<TeamSettings>('team', DEFAULTS);
  const [own, setOwn] = useStored('team-own', false); // المستخدم يختار الموظفين بنفسه
  const [savedStaff, setStaff] = useStored<StaffPick[]>('team-staff', NO_STAFF);
  const info = useInfo().data;
  const codexOff = info?.codex?.state === 'off';
  const staff = useMemo(() => (codexOff ? withoutCodex(savedStaff) : savedStaff), [codexOff, savedStaff]);
  const roles = useQuery<Catalog>(urls.catalog).data?.roles;
  const [noQuestions, setNoQuestions] = useState(false); // «بدون أسئلة» لهذا الفريق بس، وما تنحفظ للجاي
  const [starting, setStarting] = useState(false);
  const chosen = { ...DEFAULTS, ...saved };
  const settings: TeamSettings = { ...chosen, model: usableModel(chosen.model, info), memberModel: usableModel(chosen.memberModel, info), ...(noQuestions && { mode: 'bypassPermissions' as const }) };
  const draftKey = `team:new:${pid}`;
  const members = useMemo<Satellite[]>(() => (own
    ? staff.map((p) => ({ name: staffName(p, roles ?? []), note: staffNote(p, roles ?? []), codex: engineOf(staffModel(p) ?? settings.memberModel) === 'codex', glow: 'idle' }))
    : Array.from({ length: settings.size }, (_, i) => ({ name: tr(`موظف ${i + 1}`, `Specialist ${i + 1}`), note: tr('القائد يختاره', 'Chosen by the lead'), glow: 'idle', ghost: true }))), [own, staff, roles, settings.size, settings.memberModel]);
  const searchFiles = useCallback((query: string, signal: AbortSignal) => api.search(pid, query, signal), [pid]);

  const set = (changes: Partial<TeamSettings>) => setSaved({ ...DEFAULTS, ...saved, ...changes });
  const start = async ({ text }: OutgoingMessage) => {
    if (own && !staff.length) {
      toast(tr('اختار موظف واحد على الأقل، أو خلي القائد يختار', 'Choose at least one specialist, or let the lead choose'));
      return false;
    }
    setStarting(true);
    const made = await trusted(() => api.createTeam(pid, text, settings, own ? staff : 'auto', isolation.on));
    setStarting(false);
    if (!made) return false;
    invalidate((key) => key === urls.teams(pid));
    go({ page: 'project', pid, team: made.id }, { replace: true });
    return true;
  };

  return (
    <>
      <TopBar title={tr('فريق جديد', 'New team')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col justify-center px-5 py-8">
          <Hero
            bot={<div className="mb-3 w-full"><Orbit lead={{ state: starting ? 'thinking' : 'idle', note: starting ? tr('يبدي…', 'Starting…') : tr('يقسم الشغل ويراجعه', 'Splits up the work and reviews it') }} members={members} height={230} /></div>}
            title={<>{tr('شنو يسوي الفريق بـ ', 'What should the team do in ')}<bdi>{project.name}</bdi>{tr('؟', '?')}</>}
            note={tr('القائد يفهم الهدف ويوزع المهام، والموظفين يشتغلون بنفس الوقت ويكلمون بعض. تشوف كل شي، وتكدر تكتب لأي واحد منهم.', 'The lead works out the goal and assigns the tasks, and the specialists work at the same time and talk to each other. You see everything, and can write to any of them.')}
          >
            <KindSwitch pid={pid} value="team" className="mx-auto w-fit" />
            <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-4 rounded-[16px] surface px-5 py-4 text-[13px] text-ink-subtle">
              <Segmented label={tr('منو يختار الموظفين', 'Who chooses the specialists')} value={own ? 'own' : 'auto'} onChange={(v) => setOwn(v === 'own')} options={[{ value: 'auto', label: tr('القائد يختار الموظفين', 'The lead chooses') }, { value: 'own', label: tr('أنا أختارهم', 'I choose') }]} />
              {own ? <div className="basis-full"><StaffPicker value={staff} model={settings.memberModel} onChange={setStaff} /></div> : <span className="flex items-center gap-3">
                {tr('لحد كم موظف', 'Up to how many')}
                <Segmented label={tr('عدد الموظفين', 'Number of specialists')} value={String(settings.size) as (typeof SIZES)[number]} options={SIZES.map((n) => ({ value: n, label: n }))} onChange={(n) => set({ size: Number(n) })} />
              </span>}
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <ModelPicker side="bottom" label={tr('موديل القائد', 'Lead model')} prefix={tr('القائد', 'Lead')} model={settings.model} effort={settings.effort} onModel={(model) => set({ model })} onEffort={(effort) => set({ effort })} />
                <ModelPicker side="bottom" label={tr('موديل الموظفين', "Specialists' model")} prefix={tr('الموظفين', 'Specialists')} model={settings.memberModel} onModel={(memberModel) => set({ memberModel })} />
              </span>
              <p className="basis-full text-center text-xs leading-relaxed">{tr('كل موظف جلسة كاملة لوحده، فالفريق يصرف أكثر من Agent واحد. الصرف يبين قدامك وهو يشتغل، وتكدر تحطله سقف من تحت ويوقف لوحده.', 'Each specialist is a full session of its own, so a team uses more than one agent does. Usage shows as it works, and you can set a cap below so it stops by itself.')}</p>
            </div>
            <Starters list={project.blank ? EMPTY : EXISTING} draftKey={draftKey} />
          </Hero>
        </div>
      </div>
      <div className="mx-auto w-full max-w-[820px] px-5 pb-4">
        <Composer
          draftKey={draftKey}
          label={tr('هدف الفريق', 'Team goal')}
          placeholder={tr('اكتب الهدف: شنو تريد يطلع بالأخير، وشلون نعرف إنه صحيح', "Write the goal: what should come out at the end, and how we know it's right")}
          action={tr('شغّل الفريق', 'Start the team')}
          busy={false}
          autoFocus
          withImages={false}
          searchFiles={searchFiles}
          onSend={start}
          tools={(
            <>
              <ModePicker value={settings.mode} modes={TEAM_MODES} scope={tr('هذا الفريق', 'this team')} onChange={(mode) => { setNoQuestions(mode === 'bypassPermissions'); if (mode !== 'bypassPermissions') set({ mode }); }} />
              <IsolationToggle isolation={isolation} />
              <BudgetPicker scope="team" value={settings.budget} onChange={(budget) => set({ budget })} />
            </>
          )}
        />
      </div>
    </>
  );
}
