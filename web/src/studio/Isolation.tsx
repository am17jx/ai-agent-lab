// النسخة المعزولة: اختيارها قبل المهمة، وشريطها فوق أي جلسة تشتغل بيها
import { Copy, FolderPen } from 'lucide-react';
import { urls } from './client';
import { NOUNS, count } from './format';
import { useFiles } from './files';
import { tr } from './lang';
import { useLayout } from './layout';
import { buttons } from './parts';
import { useQuery } from './query';
import { formatRoute } from './route';
import { useStored } from './storage';
import type { Changes } from './types';

// الاختيار محفوظ لكل مشروع، وهو شغال من البداية. بدون git ما في نسخ
export function useIsolation(pid: string) {
  const [wanted, setWanted] = useStored(`isolated:${pid}`, true);
  const changes = useQuery<Changes>(urls.changes(pid)).data;
  const can = changes === undefined || changes.repo || changes.untrusted === true;
  return { on: wanted && can, can, set: setWanted };
}

export function IsolationToggle({ isolation }: { isolation: ReturnType<typeof useIsolation> }) {
  const { on, can, set } = isolation;
  const Icon = on ? Copy : FolderPen;
  const title = !can
    ? tr('النسخة المعزولة تحتاج المشروع يكون git، فالشغل يصير على ملفاتك مباشرة', 'An isolated copy needs the project to be a git repository, so the work happens directly on your files')
    : on
      ? tr('يشتغل على نسخة من المشروع، وملفاتك ما تتغير لحد ما تراجع وتدمج', "Works on a copy of the project. Your files don't change until you review and merge")
      : tr('يعدّل ملفات مشروعك مباشرة', 'Edits your project files directly');
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={!can}
      title={title}
      aria-label={tr(`نسخة معزولة. ${title}`, `Isolated copy. ${title}`)}
      onClick={() => set(!on)}
      className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors enabled:hover:bg-raised disabled:opacity-50 ${on ? 'text-sky' : 'text-ink-subtle'}`}
    >
      <Icon size={15} /> <span className="@max-md:sr-only">{on ? tr('نسخة معزولة', 'Isolated copy') : tr('على ملفاتك', 'On your files')}</span>
    </button>
  );
}

// الجلسة المفتوحة تشتغل بنسخة: وين شغلها، وشلون يوصل للمشروع
export function CopyStrip({ busy }: { busy: boolean }) {
  const files = useFiles();
  const { changes } = useLayout();
  if (!files?.copy) return null;
  return (
    <div className="flex items-center gap-3 border-b border-sky-deep/50 bg-sky-night/50 px-5 py-2 text-[13px] text-sky-light">
      <Copy size={14} className="shrink-0" />
      <p className="min-w-0 flex-1 leading-relaxed">{changes ? tr(`${count(changes, NOUNS.file)} بالنسخة المعزولة، وبعدها ما وصلت لمشروعك`, `${count(changes, NOUNS.file)} in the isolated copy, not in your project yet`) : busy ? tr('يشتغل بنسخة معزولة، وملفاتك ما تتغير', "Working in an isolated copy. Your files don't change") : tr('نسخة معزولة، وما بيها شي ينتظر الدمج', 'Isolated copy, with nothing waiting to be merged')}</p>
      {!!changes && <a href={formatRoute({ page: 'project', pid: files.pid, section: 'review', item: files.copy })} className={`${busy ? buttons.outline : buttons.solid} !px-3 !py-1.5`}>{tr('راجع وادمج', 'Review and merge')}</a>}
    </div>
  );
}
