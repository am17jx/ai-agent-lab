// جلسات المشروع: المحادثات والفرق بقائمة وحدة، الأحدث فوق. المحادثات من تاريخ Claude Code نفسه، فاللي بدت بالترمينال تبين هنا هم
import { Copy, Ellipsis, GitPullRequestArrow, Pencil, Search, Trash2, UsersRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { ago, dayGroup, fullTime } from './format';
import { tr } from './lang';
import { ConfirmDialog, MenuItem, MenuLine, MenuList, Nucleus, Popover, PromptDialog, attempt, chatGlow, teamGlow, useNow, type Glow } from './parts';
import { useQuery } from './query';
import { formatRoute, go, type Route } from './route';
import type { ChatSummary, TeamList, TeamSummary } from './types';

interface Entry {
  id: string;
  at: number;
  title: string;
  glow: Glow;
  bold: boolean;
  route: Route;
  chat?: ChatSummary;
  team?: TeamSummary;
}

const SEARCH_FROM = 9;

export function entriesOf(pid: string, chats: ChatSummary[], teams: TeamSummary[], now: number): Entry[] {
  const list: Entry[] = [
    ...chats.map((chat) => ({ id: chat.id, at: chat.updatedAt ?? now, title: chat.title, glow: chatGlow(chat), bold: chat.unread || chat.waiting > 0, route: { page: 'project', pid, chat: chat.id } as const, chat })),
    ...teams.map((team) => ({ id: team.id, at: team.updatedAt, title: team.goal, glow: teamGlow(team), bold: team.waiting > 0, route: { page: 'project', pid, team: team.id } as const, team })),
  ];
  return list.sort((a, b) => b.at - a.at);
}

type Asking = { kind: 'rename' | 'remove'; entry: Entry };

export function Sessions({ pid, current }: { pid: string; current?: string }) {
  const now = useNow();
  const chats = useQuery<ChatSummary[]>(urls.chats(pid));
  const teams = useQuery<TeamList>(urls.teams(pid));
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);
  const entries = useMemo(() => entriesOf(pid, chats.data ?? [], teams.data?.teams ?? [], now), [pid, chats.data, teams.data, now]);
  const words = query.trim().toLowerCase();
  const shown = words ? entries.filter((e) => e.title.toLowerCase().includes(words)) : entries;

  const copy = async (entry: Entry) => {
    const made = await attempt(api.fork(pid, entry.id));
    if (made?.id) go({ page: 'project', pid, chat: made.id });
  };
  const remove = async ({ id, team }: Entry) => {
    const done = await attempt(team ? api.removeTeam(pid, id) : api.removeChat(pid, id));
    if (done !== undefined && id === current) go({ page: 'project', pid }, { replace: true });
  };

  let group = '';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {entries.length >= SEARCH_FROM && (
        <div className="relative mx-3 mb-1">
          <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="text" dir={dirOf(query)} value={query} aria-label={tr('دوّر بالجلسات', 'Search sessions')} placeholder={tr('دوّر بالجلسات', 'Search sessions')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} className="w-full rounded-xl border border-line bg-jet py-1.5 pe-3 ps-9 text-[13px] placeholder:text-ink-subtle focus:border-cerulean focus:outline-none" />
        </div>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {shown.map((entry) => {
          const label = dayGroup(entry.at, now);
          const heading = label !== group && label;
          group = label;
          return (
            <li key={entry.id}>
              {heading && <p className="px-2.5 pb-1 pt-3 text-xs text-ink-subtle">{heading}</p>}
              <Row entry={entry} now={now} active={entry.id === current} onAsk={(kind) => setAsking({ kind, entry })} onCopy={() => copy(entry)} />
            </li>
          );
        })}
        {!shown.length && (
          <li className="px-3 py-8 text-center text-[13px] leading-relaxed text-ink-subtle">
            {words ? tr('ما في جلسة بهذا الاسم', 'No session with this name') : chats.error ? chats.error.message : chats.loading ? tr('يجيب الجلسات…', 'Getting sessions…') : tr('ما في جلسات بعد. اكتب أول رسالة وتنحفظ هنا.', "No sessions yet. Write your first message and it's saved here.")}
          </li>
        )}
      </ul>

      {asking?.kind === 'rename' && (
        <PromptDialog title={tr('غيّر العنوان', 'Rename')} label={tr('عنوان المحادثة', 'Chat title')} value={asking.entry.title.slice(0, 120)} action={tr('احفظ', 'Save')} onClose={() => setAsking(null)} onSubmit={(title) => attempt(api.updateChat(pid, asking.entry.id, { title }))} />
      )}
      {asking?.kind === 'remove' && (
        <ConfirmDialog title={asking.entry.team ? tr('تحذف الفريق؟', 'Delete the team?') : tr('تحذف المحادثة؟', 'Delete the chat?')} action={tr('احذف', 'Delete')} onConfirm={() => remove(asking.entry)} onClose={() => setAsking(null)}>
          <p className="mb-2 text-ink"><bdi>{asking.entry.title || tr('بدون عنوان', 'Untitled')}</bdi></p>
          {asking.entry.team ? tr('ينحذف الفريق ومحادثات أعضائه، وما يرجعون.', "The team and its members' chats are deleted for good.") : tr('تنحذف نهائيًا، حتى من Claude Code بالترمينال.', "It's deleted for good, including from Claude Code in the terminal.")}{tr(' ملفات المشروع تبقى مثل ما هي', ' Project files stay as they are')}{(asking.entry.team ?? asking.entry.chat)?.copy ? tr('، والتغييرات اللي ما اندمجت تبقى بصفحة المراجعة', ', and unmerged changes stay on the Review page') : ''}.
        </ConfirmDialog>
      )}
    </div>
  );
}

function Row({ entry, now, active, onAsk, onCopy }: { entry: Entry; now: number; active: boolean; onAsk: (kind: Asking['kind']) => void; onCopy: () => void }) {
  const { team, title, glow, bold, at } = entry;
  return (
    <div className={`group/row relative flex items-center rounded-[10px] transition-colors ${active ? 'bg-cerulean/22' : 'hover:bg-raised/70'}`}>
      <a href={formatRoute(entry.route)} aria-current={active ? 'page' : undefined} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-2.5 py-2">
        <Nucleus state={glow} size={17} />
        <span className="min-w-0 flex-1">
          <span dir={dirOf(title)} className={`block truncate text-page text-[13.5px] ${active ? 'text-white' : bold ? 'font-medium text-ink' : 'text-ink-muted'}`}>{title || tr('بدون عنوان', 'Untitled')}</span>
          {!team && entry.chat?.copy && <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-subtle"><GitPullRequestArrow size={12} />{tr(' نسخة معزولة', ' Isolated copy')}</span>}
          {team && <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-subtle"><UsersRound size={12} />{tr(' فريق', ' Team')}{team.tasks > 0 && <> · <bdi dir="ltr">{team.done}/{team.tasks}</bdi></>}{team.copy && tr(' · نسخة معزولة', ' · isolated copy')}</span>}
        </span>
        <time title={fullTime(at)} className="shrink-0 text-[11px] text-ink-subtle group-focus-within/row:opacity-0 group-hover/row:opacity-0 pointer-coarse:me-7 pointer-coarse:!opacity-100">{ago(at, now)}</time>
      </a>
      <span className="absolute end-1 top-1/2 -translate-y-1/2 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100">
        <Popover
          align="end"
          trigger={(props) => <button type="button" {...props} aria-label={tr(`خيارات: ${title || 'بدون عنوان'}`, `Options: ${title || 'Untitled'}`)} className="flex size-7 items-center justify-center rounded-lg text-ink-subtle hover:bg-line-strong hover:text-ink"><Ellipsis size={15} /></button>}
        >
          {(close) => (
            <MenuList label={tr('خيارات الجلسة', 'Session options')}>
              {!team && <MenuItem icon={<Pencil size={14} />} onClick={() => { close(); onAsk('rename'); }}>{tr('غيّر العنوان', 'Rename')}</MenuItem>}
              {!team && <MenuItem icon={<Copy size={14} />} note={tr('محادثة جديدة تبدي من نفس الكلام، وهاي تبقى', 'A new chat starts from the same conversation, and this one stays')} onClick={() => { close(); onCopy(); }}>{tr('انسخها', 'Duplicate')}</MenuItem>}
              {!team && <MenuLine />}
              <MenuItem danger icon={<Trash2 size={14} />} onClick={() => { close(); onAsk('remove'); }}>{team ? tr('احذف الفريق', 'Delete team') : tr('احذف المحادثة', 'Delete chat')}</MenuItem>
            </MenuList>
          )}
        </Popover>
      </span>
    </div>
  );
}
