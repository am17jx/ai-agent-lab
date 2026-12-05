import type { RunSummary } from './api';
import { EmptyState, LoadingLabel, ScreenTitle, Skeleton, formatTime, roseCard } from './ui';

type Props = { runs: RunSummary[] | null; offline: boolean; onOpen: (runId: string) => void };

// الموافقات: التنفيذات الواقفة تنتظر قرار. القرار نفسه من صفحة التنفيذ
export default function Approvals({ runs, offline, onOpen }: Props) {
  const pending = runs?.filter((r) => r.status === 'waiting_approval');

  return (
    <>
      <ScreenTitle title="الموافقات">كل تنفيذ واقف ينتظر قرار إنسان.</ScreenTitle>

      {pending === undefined ? (
        !offline && (
          <div role="status">
            <LoadingLabel />
            <Skeleton className="h-28 rounded-[20px]" />
          </div>
        )
      ) : pending.length === 0 ? (
        <EmptyState bot="done">ما فيه شي ينتظر موافقتك هسه.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-5">
          {pending.map((run) => (
            <li key={run.id}>
              <button
                onClick={() => onOpen(run.id)}
                className={`${roseCard} flex w-full animate-pulse-ring flex-col gap-2 text-start`}
              >
                <span className="text-xs text-rose-light"><bdi>{run.workflow}</bdi> · {formatTime(run.startedAt)}</span>
                <span dir="auto" className="text-base font-semibold">{run.preview}</span>
                <span className="text-[13px] text-ink-muted">افتح التنفيذ، وراجع النتيجة، وقرّر ←</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
