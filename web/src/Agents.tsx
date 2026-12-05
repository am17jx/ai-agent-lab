import type { AgentInfo } from './api';
import { loadedOnce, usePolling } from './usePolling';
import { ErrorMessage, LoadingLabel, ScreenTitle, Skeleton, card, primaryButton } from './ui';

type Props = { onOpen: (id: string) => void; onNew: () => void };

// شاشة الـ Agents: بطاقة لكل Agent، والضغط عليها يفتح التعديل
export default function Agents({ onOpen, onNew }: Props) {
  const { data: agents, error } = usePolling<AgentInfo[]>('/api/agents', loadedOnce);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ScreenTitle title="الـ Agents">كل Agent ملف إعدادات: دور، وتعليمات، وشكل مخرجات. ما يحتاج كود.</ScreenTitle>
        <button onClick={onNew} className={primaryButton}>+ Agent جديد</button>
      </div>
      {agents === null ? (
        error ? <ErrorMessage message={error} /> : (
          <div role="status">
            <LoadingLabel />
            <Skeleton className="h-48 rounded-[20px]" />
          </div>
        )
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
          {agents.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => onOpen(a.id)}
                className={`${card} flex size-full flex-col gap-2.5 text-start transition-colors hover:border-line-bold`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <code dir="ltr" className={`font-mono text-[13px] ${a.active ? 'text-sky' : 'text-ink-subtle'}`}>{a.id}</code>
                  {!a.active && <span className="rounded-full bg-line px-[9px] py-[3px] text-[11px] text-ink-muted">معطّل</span>}
                </span>
                <span className="text-sm leading-7 text-ink">{a.description}</span>
                <span className="mt-auto text-xs text-ink-subtle">
                  يُستخدم بـ: {a.workflows.length > 0 ? a.workflows.join('، ') : 'ما مستخدم بعد'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
