// محادثة عضو وحد بالفريق: كل خطوة سواها، وتكدر تكتبله مباشرة
import { UsersRound } from 'lucide-react';
import { useCallback, useMemo, type ReactNode } from 'react';
import { ChatContext, type ChatContextValue } from './chatContext';
import { api } from './client';
import { Peek } from './Code';
import type { OutgoingMessage } from './Composer';
import { Conversation } from './Conversation';
import { dirOf } from './direction';
import { useFiles } from './files';
import { CopyStrip } from './Isolation';
import { tr } from './lang';
import { useLayout } from './layout';
import { useChat, useTeam } from './live';
import { Markdown } from './Markdown';
import { Nucleus, attempt, buttons, memberGlow } from './parts';
import { ContextMeter, useInfo } from './Pickers';
import { formatRoute, go } from './route';
import { LEAD_NAME, MEMBERS, TASKS, engineOf, modelName, personName } from './text';
import { Opening, TopBar } from './TopBar';
import type { Member, Project, TeamState } from './types';
import { useTrusted } from './useTrusted';

// التنقل بين الأعضاء بدون رجوع لشاشة الفريق
function MemberTabs({ pid, team, current }: { pid: string; team: TeamState; current: string }) {
  const tab = 'flex h-8 shrink-0 items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors';
  return (
    <nav aria-label={tr('أعضاء الفريق', 'Team members')} className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-3 py-1.5 [scrollbar-width:none]">
      <a href={formatRoute({ page: 'project', pid, team: team.id })} className={`${tab} text-ink-muted hover:bg-raised hover:text-ink`}><UsersRound size={14} />{tr(' الفريق', ' Team')}</a>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
      {team.members.map((m) => (
        <a key={m.id} href={formatRoute({ page: 'project', pid, team: team.id, member: m.id })} aria-current={m.id === current ? 'page' : undefined} title={MEMBERS[m.status]} className={`${tab} ${m.id === current ? 'bg-raised text-white shadow-[inset_0_0_0_1px_var(--color-line-strong)]' : 'text-ink-subtle hover:text-ink'}`}>
          <Nucleus state={memberGlow(m.status)} size={15} /> <bdi>{personName(m.name)}</bdi>
        </a>
      ))}
    </nav>
  );
}

function About({ member, team }: { member: Member; team: TeamState }) {
  const models = useInfo().data?.models ?? [];
  const task = team.tasks.find((t) => t.id === member.current);
  let body: ReactNode = null;
  if (member.lead) body = <p className="text-[13px] leading-relaxed text-ink-subtle">{tr('يقسم الشغل ويتابعه ويراجعه. ما عنده أدوات تعديل، فكل تغيير بالملفات يسويه عضو.', 'Splits up the work, follows it and reviews it. The lead has no editing tools, so every file change is made by a member.')}</p>;
  else if (task) {
    body = (
      <div>
        <p className="text-xs text-sky">{TASKS[task.status]}: <bdi dir="ltr" className="font-mono">{task.id}</bdi></p>
        <p dir={dirOf(task.title)} className="mt-0.5 text-page text-[14px] text-ink">{task.title}</p>
        {task.details && <div className="mt-1"><Peek height={70}><Markdown text={task.details} className="note" /></Peek></div>}
      </div>
    );
  }
  return (
    <section aria-label={tr('عن العضو', 'About this member')} className="mb-5 space-y-2.5 rounded-[16px] surface px-4 py-3.5">
      {member.role && <p dir={dirOf(member.role)} className="text-page text-[13px] leading-relaxed text-ink-muted">{member.role}</p>}
      {body}
      {member.model && <p className="text-xs text-ink-subtle">{tr('يشتغل بـ ', 'Runs on ')}<bdi dir="ltr">{engineOf(member.model) === 'codex' ? 'Codex' : 'Claude'} · {modelName(member.model, models)}</bdi></p>}
      {member.status === 'held' && <p className="text-[13px] text-amber">{tr('أوقفته. اكتبله حتى يرجع للشغل.', 'You stopped this member. Send a message to bring them back to work.')}</p>}
      {member.error && <p className="text-[13px] leading-relaxed text-danger wrap-anywhere">{tr('وقف بخطأ: ', 'Stopped with an error: ')}<bdi>{member.error}</bdi></p>}
    </section>
  );
}

export function MemberView({ project, tid, mid }: { project: Project; tid: string; mid: string }) {
  const pid = project.id;
  const team = useTeam(pid, tid);
  const chat = useChat(pid, mid);
  const layout = useLayout();
  const info = useInfo();
  const trusted = useTrusted(project);
  const copy = useFiles()?.copy;
  const searchFiles = useCallback((query: string, signal: AbortSignal) => api.search(pid, query, signal, copy), [pid, copy]);
  const busy = chat.state !== null && chat.state.status !== 'idle';
  const context = useMemo<ChatContextValue>(() => ({ pid, cid: mid, busy, showChanges: layout.showChanges }), [pid, mid, busy, layout.showChanges]);

  const member = team.state?.members.find((m) => m.id === mid);
  if (!team.state || !chat.state || !member) {
    const error = team.error?.text ?? chat.error?.text ?? (team.state && !member ? tr('هذا العضو مو بالفريق', "This member isn't on the team") : undefined);
    return (
      <Opening title={error ? tr('المحادثة ما انفتحت', "The chat didn't open") : ''} error={error}>
        <button type="button" onClick={() => go({ page: 'project', pid, team: tid })} className={buttons.outline}>{tr('ارجع للفريق', 'Back to the team')}</button>
      </Opening>
    );
  }

  const name = member.lead ? LEAD_NAME : member.name;
  const send = async (message: OutgoingMessage) => (await trusted(() => api.sendToMember(pid, tid, mid, message))) !== undefined;
  return (
    <ChatContext value={context}>
      <TopBar icon={<Nucleus state={memberGlow(member.status)} size={18} />} title={<><bdi>{name}</bdi> <span className="text-ink-subtle">· <bdi>{team.state.goal.split('\n')[0]}</bdi></span></>} />
      <MemberTabs pid={pid} team={team.state} current={mid} />
      <CopyStrip busy={busy} />
      <Conversation
        state={chat.state}
        above={<About member={member} team={team.state} />}
        empty={<p className="py-6 text-center text-sm text-ink-subtle">{tr('بعده ما بدا. أول مهمة توصله تبين هنا.', "Hasn't started yet. Their first task will show up here.")}</p>}
        onSend={send}
        onDecide={(card, decision) => attempt(api.decideMember(pid, tid, mid, card.id, decision))}
        composer={{
          draftKey: mid,
          busy,
          label: tr(`رسالتك إلى ${name}`, `Your message to ${name}`),
          placeholder: busy ? tr(`اكتب إلى ${name}، وتوصله بين خطوة وخطوة`, `Write to ${name}. They get it between steps`) : tr(`اكتب إلى ${name}`, `Write to ${name}`),
          commands: chat.state.commands ?? info.data?.commands,
          searchFiles,
          onStop: () => attempt(api.stopMember(pid, tid, mid)),
          meter: <ContextMeter context={chat.state.context} busy={busy} />,
        }}
      />
    </ChatContext>
  );
}
