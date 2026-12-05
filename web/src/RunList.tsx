import type { RunSummary } from './api';
import { EmptyState, LoadingLabel, ScreenTitle, Skeleton, StatusBadge, formatTime, linkButton } from './ui';

type Props = { runs: RunSummary[] | null; offline: boolean; onOpen: (runId: string) => void };

// جدول التنفيذات (يتحدث كل 3 ثواني من App)
export default function RunList({ runs, offline, onOpen }: Props) {
  return (
    <>
      <ScreenTitle title="التنفيذات">تتحدث تلقائيًا. «التفاصيل» تعرض خطوات التنفيذ.</ScreenTitle>

      {runs === null ? (
        !offline && (
          <div role="status">
            <LoadingLabel />
            <Skeleton className="h-48 rounded-[20px]" />
          </div>
        )
      ) : runs.length === 0 ? (
        <EmptyState>لا توجد تنفيذات بعد. أول تشغيل يبدأ من «تشغيل جديد».</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-line bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-xs text-ink-subtle">
              <tr>
                <th className="px-[18px] py-3.5 text-start font-medium">الحالة</th>
                <th className="px-[18px] py-3.5 text-start font-medium">المدخل</th>
                <th className="px-[18px] py-3.5 text-start font-medium">الـ Workflow</th>
                <th className="px-[18px] py-3.5 text-start font-medium">الوقت</th>
                <th className="px-[18px] py-3.5"><span className="sr-only">التفاصيل</span></th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className="border-t border-line">
                  <td className="px-[18px] py-3.5"><StatusBadge status={run.status} /></td>
                  <td dir="auto" className="max-w-xs truncate px-[18px] py-3.5">{run.preview}</td>
                  <td className="whitespace-nowrap px-[18px] py-3.5 text-ink-muted">{run.workflow}</td>
                  <td className="whitespace-nowrap px-[18px] py-3.5 text-ink-subtle">{formatTime(run.startedAt)}</td>
                  <td className="px-[18px] py-3.5">
                    <button onClick={() => onOpen(run.id)} className={linkButton}>التفاصيل</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
