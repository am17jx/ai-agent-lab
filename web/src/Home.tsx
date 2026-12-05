import type { RunSummary, WorkflowSummary } from './api';
import type { Screen } from './App';
import { AgentBot, botStateFromRunStatus } from './AgentBot';
import { LoadingLabel, Skeleton, StatusBadge, card, cardTitle, formatTime, item, linkButton, primaryButton, roseCard, secondaryButton } from './ui';

type Props = {
  runs: RunSummary[] | null;
  workflows: WorkflowSummary[] | null;
  offline: boolean;
  onGo: (screen: Screen) => void;
  onOpen: (runId: string) => void;
};

// الرئيسية: النواة، وأرقام سريعة، وآخر التنفيذات
export default function Home({ runs, workflows, offline, onGo, onOpen }: Props) {
  const pending = runs?.filter((r) => r.status === 'waiting_approval').length;
  // النواة تعكس حالة المنصة هسه: السيرفر ما يرد (خطأ)، أو فيه تنفيذ يشتغل، أو ينتظر قرار،
  // وإلا حالة آخر تنفيذ (خلص، أو فشل، أو جاهزة إذا ماكو تنفيذات)
  const botState = offline
    ? 'error'
    : runs?.some((r) => r.status === 'running')
      ? 'thinking'
      : pending
        ? 'waiting'
        : botStateFromRunStatus(runs?.[0]?.status ?? '');

  return (
    <>
      <section className={`${card} flex flex-wrap items-center gap-6`}>
        <AgentBot state={botState} size={150} />
        <div className="min-w-0 flex-[1_1_320px]">
          <h1 className="mb-2 text-[26px] font-semibold">ابني Agents، واربطها، وخلّيها تشتغل</h1>
          <p className="mb-5 text-[15px] leading-[1.8] text-ink-muted">
            كل Agent إله دور وتعليمات وشكل مخرجات. تربطهم بـ workflow، وتشغّله، وتراقب كل خطوة، وتوافق قبل أي قرار حساس.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button onClick={() => onGo('run')} className={primaryButton}>شغّل workflow</button>
            <button onClick={() => onGo('workflows')} className={secondaryButton}>شوف الـ Workflows</button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-5">
        <StatCard
          title="الـ Workflows"
          value={workflows?.length}
          note={workflows?.map((w) => w.name).join('، ') ?? '—'}
          onClick={() => onGo('workflows')}
        />
        <StatCard title="التنفيذات" value={runs?.length} note="محفوظة بـ runs/، وتتحدث تلقائيًا" onClick={() => onGo('runs')} />
        <StatCard
          title="بانتظار موافقتك"
          value={pending}
          note="راجع النتيجة قبل ما تنعتمد"
          onClick={() => onGo('approvals')}
          rose
          pulse={!!pending}
        />
      </section>

      <section className={card}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className={cardTitle}>آخر التنفيذات</h2>
          <button onClick={() => onGo('runs')} className={linkButton}>كل التنفيذات</button>
        </div>
        {runs === null ? (
          !offline && (
            <div role="status" className="space-y-2.5">
              <LoadingLabel />
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[52px] rounded-[14px]" />)}
            </div>
          )
        ) : runs.length === 0 ? (
          <p className="text-sm text-ink-subtle">لا توجد تنفيذات بعد. أول تشغيل يبدأ من «شغّل workflow».</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {runs.slice(0, 3).map((run) => (
              <li key={run.id}>
                <button
                  onClick={() => onOpen(run.id)}
                  className={`${item} flex w-full flex-wrap items-center gap-3 border-line text-start transition-colors hover:border-line-strong`}
                >
                  <StatusBadge status={run.status} />
                  <span dir="auto" className="min-w-0 flex-[1_1_200px] truncate text-sm">{run.preview}</span>
                  <span className="text-xs text-ink-subtle"><bdi>{run.workflow}</bdi> · {formatTime(run.startedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function StatCard({ title, value, note, rose = false, pulse = false, onClick }: {
  title: string;
  value: number | undefined;
  note: string;
  rose?: boolean;
  pulse?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`${rose ? roseCard : `${card} hover:border-line-strong`} text-start transition-colors ${pulse ? 'animate-pulse-ring' : ''}`}
    >
      <span className={`mb-1.5 block text-[13px] ${rose ? 'text-rose-soft' : 'text-sky'}`}>{title}</span>
      <span className="block font-display text-[26px] font-semibold">{value ?? '—'}</span>
      <span className="mt-1 block text-[13px] text-ink-subtle">{note}</span>
    </button>
  );
}
