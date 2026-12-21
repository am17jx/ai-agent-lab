// شاشة الفريق: الكل بالمدار، ومهامهم تحته، وكلامهم يمه، وتحت قراراتك ورسالتك للقائد
import { CirclePause, GitCompareArrows, Play, Square } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { BotState } from '../AgentBot';
import { Board } from './Board';
import { api, urls } from './client';
import { Composer, type OutgoingMessage } from './Composer';
import { dirOf } from './direction';
import { EditedFiles } from './EditedFiles';
import { editedFiles } from './edits';
import { Feed } from './Feed';
import { NOUNS, count, duration, tokens } from './format';
import { useFiles } from './files';
import { BudgetPicker } from './Budget';
import { CopyStrip } from './Isolation';
import { tr } from './lang';
import { useLayout } from './layout';
import { useTeam } from './live';
import { Markdown } from './Markdown';
import { Orbit, type Satellite } from './Orbit';
import { CopyButton, Nucleus, Segmented, attempt, buttons, memberGlow, teamGlow } from './parts';
import { ModePicker, ModelPicker, TEAM_MODES, useInfo } from './Pickers';
import { useQuery } from './query';
import { RequestDock } from './Requests';
import { formatRoute, go } from './route';
import { spent, teamSpend } from './spending';
import { SpendStrip } from './Spend';
import { MEMBERS, engineOf, teamReason } from './text';
import { Opening, TopBar } from './TopBar';
import type { Item, Member, Project, TeamSettings, TeamState } from './types';
import { useTrusted } from './useTrusted';

// ---- شنو يسوي كل واحد ----
function memberNote(m: Member, state: TeamState): string {
  if (m.status === 'working') return state.tasks.find((t) => t.id === m.current)?.title ?? MEMBERS.working;
  return m.status === 'idle' ? m.role : MEMBERS[m.status];
}

const spentBy = (m: Member) => (spent(m.usage) ? tokens(spent(m.usage)) : undefined);

function leadNow(state: TeamState): { state: BotState; note: string } {
  const lead = state.members.find((m) => m.lead)!;
  if (lead.status === 'waiting') return { state: 'waiting', note: MEMBERS.waiting };
  if (lead.status === 'working') return { state: 'thinking', note: state.status === 'done' ? tr('يلخّص اللي صار', 'Summing up what happened') : state.tasks.length ? tr('يتابع الشغل', 'Following the work') : tr('يفهم المطلوب ويقسمه', "Working out what's needed and splitting it up") };
  if (state.status === 'done') return { state: 'done', note: tr('خلص الشغل', 'Finished the work') };
  if (lead.status === 'error') return { state: 'error', note: MEMBERS.error };
  return { state: 'idle', note: state.members.some((m) => m.status === 'working') ? tr('ينتظر الأعضاء', 'Waiting for the members') : state.status === 'running' ? tr('جاهز', 'Ready') : tr('متوقف', 'Paused') };
}

function Banner({ state, onResume }: { state: TeamState; onResume: () => void }) {
  if (state.status !== 'paused' && state.status !== 'stopped') return null;
  const paused = state.status === 'paused';
  return (
    <div role="status" className={`flex flex-wrap items-center gap-3 border-b px-5 py-2.5 text-[13px] leading-relaxed ${paused ? 'border-amber/25 bg-amber/5 text-amber' : 'border-line bg-panel text-ink-muted'}`}>
      <CirclePause size={16} className="shrink-0" />
      <p dir={dirOf(teamReason(state.reason))} className="min-w-[200px] flex-1 wrap-anywhere">{teamReason(state.reason)}</p>
      <button type="button" onClick={onResume} className={buttons.solid}><Play size={14} />{tr(' كمّل', ' Continue')}</button>
    </div>
  );
}

function Summary({ state }: { state: TeamState }) {
  const { showChanges, changes } = useLayout();
  const shown = state.status === 'done' && state.summary !== '';
  const edits = useQuery<{ items: Item[] }>(shown ? urls.teamEdits(state.projectId, state.id) : null).data;
  const files = useMemo(() => editedFiles(edits?.items ?? []), [edits]);
  if (!shown) return null;
  const end = state.log.findLast((e) => e.kind === 'status' && e.status === 'done')?.at;
  const members = state.members.length - 1;
  const { total } = teamSpend(state.members);
  return (
    <section aria-label={tr('النتيجة', 'Result')} className="animate-rise rounded-[18px] border border-sky-deep bg-linear-to-b from-sky-night to-card px-5 py-4">
      <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-[14px] font-semibold text-sky-light">{tr('النتيجة', 'Result')}</h2>
        <p className="text-xs text-ink-subtle">{[members > 0 && count(members, NOUNS.member), state.tasks.length > 0 && count(state.tasks.length, NOUNS.task), end && duration(end - state.createdAt), total > 0 && tr(`${tokens(total)} توكن`, `${tokens(total)} tokens`)].filter(Boolean).join(' · ')}</p>
        <span className="ms-auto"><CopyButton text={state.summary} label={tr('انسخ النتيجة', 'Copy result')} /></span>
      </header>
      <Markdown text={state.summary} className="text-sm" />
      {files.length > 0 && <div className="mt-4"><EditedFiles files={files} latest onAll={changes === null ? undefined : showChanges} /></div>}
      {!!changes && !files.length && <button type="button" onClick={showChanges} className={`${buttons.outline} mt-4`}><GitCompareArrows size={14} />{tr(' شوف التغييرات', ' See the changes')}</button>}
    </section>
  );
}

export function TeamView({ project, tid }: { project: Project; tid: string }) {
  const pid = project.id;
  const { state, error } = useTeam(pid, tid);
  const trusted = useTrusted(project);
  const info = useInfo();
  const [tab, setTab] = useState<'work' | 'talk'>('work'); // لما ما يكفي المكان لعمودين
  const copy = useFiles()?.copy;
  const searchFiles = useCallback((query: string, signal: AbortSignal) => api.search(pid, query, signal, copy), [pid, copy]);
  const satellites = useMemo<Satellite[]>(() => (state?.members ?? []).filter((m) => !m.lead).map((m) => ({
    name: m.name, codex: engineOf(m.model) === 'codex', note: memberNote(m, state!), glow: memberGlow(m.status), href: formatRoute({ page: 'project', pid, team: tid, member: m.id }), spent: spentBy(m),
  })), [state, pid, tid]);

  if (!state) {
    return (
      <Opening title={error ? tr('الفريق ما انفتح', "The team didn't open") : ''} error={error?.text}>
        <button type="button" onClick={() => go({ page: 'project', pid })} className={buttons.outline}>{tr('محادثة جديدة', 'New chat')}</button>
      </Opening>
    );
  }

  const lead = state.members.find((m) => m.lead)!;
  const running = state.status === 'running';
  const { settings } = state;
  const send = async (message: OutgoingMessage) => (await trusted(() => api.sendToMember(pid, tid, lead.id, message))) !== undefined;
  const configure = (changes: Partial<TeamSettings>) => attempt(api.updateTeam(pid, tid, changes));
  return (
    <>
      <TopBar
        icon={<Nucleus state={teamGlow({ ...state, waiting: state.requests.length, working: state.members.some((m) => m.status === 'working') })} size={18} />}
        title={<bdi>{state.goal.split('\n')[0]}</bdi>}
      >
        {running && <button type="button" onClick={() => attempt(api.stopTeam(pid, tid))} title={tr('يوقف كل الأعضاء. شغلهم يبقى، وتكدر تكمل بعدين', 'Stops all members. Their work stays, and you can continue later')} className={`${buttons.outline} !px-3 !py-1.5`}><Square size={11} fill="currentColor" />{tr(' وقّف الفريق', ' Stop the team')}</button>}
      </TopBar>
      <Banner state={state} onResume={() => trusted(() => api.resumeTeam(pid, tid))} />
      <SpendStrip state={state} />
      <CopyStrip busy={running} />

      <div className="@container flex min-h-0 flex-1 flex-col">
        <Segmented label={tr('شنو ينعرض', 'What to show')} className="mx-5 mt-3 @[900px]:hidden" value={tab} onChange={setTab} options={[{ value: 'work', label: tr('الشغل', 'Work') }, { value: 'talk', label: tr('الكلام', 'Conversation') }]} />
        <div className="flex min-h-0 flex-1">
          <div className={`min-h-0 min-w-0 flex-[1.45] space-y-5 overflow-y-auto px-5 py-5 ${tab === 'work' ? '' : '@max-[900px]:hidden'}`}>
            <Orbit lead={{ ...leadNow(state), spent: spentBy(lead), href: formatRoute({ page: 'project', pid, team: tid, member: lead.id }) }} members={satellites} log={state.log} />
            <Summary state={state} />
            <Board tasks={state.tasks} live={running} />
          </div>
          <div className={`flex min-h-0 min-w-0 flex-1 border-line @[900px]:border-s ${tab === 'talk' ? '' : '@max-[900px]:hidden'}`}><Feed state={state} /></div>
        </div>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto w-full max-w-[820px] space-y-2.5 px-5 pb-4 pt-3">
          <RequestDock requests={state.requests} onDecide={(card, decision) => attempt(api.decideMember(pid, tid, card.member!.id, card.id, decision))} />
          <Composer
            draftKey={tid}
            label={tr('رسالتك للقائد', 'Your message to the lead')}
            placeholder={running ? tr('اكتب للقائد', 'Write to the lead') : state.status === 'done' ? tr('تريد شي بعد؟ اكتب للقائد، ويرجع الفريق للشغل', 'Want anything else? Write to the lead, and the team goes back to work') : tr('اكتب للقائد حتى يرجع الفريق للشغل', 'Write to the lead to get the team back to work')}
            busy={lead.status === 'working' || lead.status === 'waiting'}
            commands={info.data?.commands}
            searchFiles={searchFiles}
            onSend={send}
            tools={(
              <>
                <ModePicker value={settings.mode} modes={TEAM_MODES} scope={tr('هذا الفريق', 'this team')} onChange={(mode) => configure({ mode })} />
                <ModelPicker engine={engineOf(settings.model)} label={tr('موديل القائد', 'Lead model')} prefix={tr('القائد', 'Lead')} model={settings.model} effort={settings.effort} onModel={(model) => configure({ model })} onEffort={(effort) => configure({ effort })} />
                <span className="@max-md:hidden"><ModelPicker label={tr('موديل الأعضاء', "Members' model")} prefix={tr('الأعضاء', 'Members')} model={settings.memberModel} onModel={(memberModel) => configure({ memberModel })} /></span>
                <BudgetPicker scope="team" value={settings.budget} used={teamSpend(state.members).total - (state.budgetFrom ?? 0)} onChange={(budget) => configure({ budget })} />
              </>
            )}
          />
        </div>
      </footer>
    </>
  );
}
