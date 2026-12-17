// بداية جلسة: محادثة وية Agent واحد، أو فريق
import { UserRound, UsersRound } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, errorText } from './client';
import { replaceDraft } from './drafts';
import { tr } from './lang';
import { Segmented } from './parts';
import { go } from './route';

// ---- رقم المحادثة الجديدة ----
// ينحجز مرة وحدة لكل مشروع ويبقى لحد ما تنرسل أول رسالة، فالإعدادات اللي يختارها المستخدم قبلها ما تضيع
const reserved = new Map<string, Promise<string>>();

function reserve(pid: string) {
  let id = reserved.get(pid);
  if (!id) {
    id = api.createChat(pid).then((c) => c.id);
    id.catch(() => reserved.delete(pid));
    reserved.set(pid, id);
  }
  return id;
}

export function useNewChat(pid: string, wanted: boolean) {
  const [chat, setChat] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [attempts, setAttempts] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    setError('');
    reserve(pid).then((id) => live && setChat(id), (err) => live && setError(errorText(err)));
    return () => { live = false; };
  }, [pid, wanted, attempts]);
  const taken = useCallback(() => {
    reserved.delete(pid);
    setChat(null);
  }, [pid]);
  const retry = useCallback(() => setAttempts((n) => n + 1), []);
  return { chat, error, retry, taken };
}

// ---- بداية الشاشة ----
export function KindSwitch({ pid, value, className = '' }: { pid: string; value: 'chat' | 'team'; className?: string }) {
  return (
    <Segmented
      label={tr('منو يشتغل', 'Who does the work')}
      className={className}
      value={value}
      onChange={(kind) => go(kind === 'team' ? { page: 'project', pid, team: 'new' } : { page: 'project', pid })}
      options={[
        { value: 'chat', label: <><UserRound size={14} />{tr(' Agent واحد', ' One agent')}</>, title: tr('يقرا ويعدّل ويشغّل وياك خطوة بخطوة', 'Reads, edits and runs things with you, step by step') },
        { value: 'team', label: <><UsersRound size={14} />{tr(' فريق', ' Team')}</>, title: tr('قائد وموظفين تختارهم: أمان، وجودة، واختبارات، وغيرهم', 'A lead and specialists you choose: security, quality, testing and more') },
      ]}
    />
  );
}

export function Starters({ list, draftKey }: { list: { title: string; text: string }[]; draftKey: string }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-2.5">
      {list.map((s) => (
        <li key={s.title}>
          <button type="button" onClick={() => replaceDraft(draftKey, s.text)} className="h-full w-full rounded-[14px] surface px-4 py-3 text-start transition-colors hover:border-sky-deep hover:bg-raised/60">
            <span className="block text-[14px] font-medium text-ink">{s.title}</span>
            <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-subtle">{s.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Hero({ bot, title, note, children }: { bot: ReactNode; title: ReactNode; note: ReactNode; children: ReactNode }) {
  return (
    <div className="animate-screen space-y-7">
      <div className="flex flex-col items-center text-center">
        {bot}
        <h2 className="mt-2 font-kufi text-[30px] font-semibold leading-normal text-balance text-white">{title}</h2>
        <p className="mt-2 max-w-[520px] text-balance text-sm leading-[1.9] text-ink-subtle">{note}</p>
      </div>
      {children}
    </div>
  );
}
