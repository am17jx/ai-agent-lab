// كرت «الملفات اللي تغيّرت»: بنهاية كل مهمة، الكود اللي انضاف وانحذف بمكانه
import { FileDiff, GitCompareArrows } from 'lucide-react';
import { memo, useState } from 'react';
import { DiffView, Peek } from './Code';
import { sameEdits, type EditedFile } from './edits';
import { NOUNS, count } from './format';
import { tr } from './lang';
import { ChangeRow } from './Panel';
import { Delta } from './parts';

const FIRST = 8; // ملفات أكثر تنعرض عند الطلب
const OPEN = 3; // لحد هذا العدد كلها مفتوحة، وفوكاه أول ملف بس

export const EditedFiles = memo(function EditedFiles({ files, latest, onAll }: {
  files: EditedFile[];
  latest: boolean; // آخر مهمة: كودها مفتوح. الأقدم تبين أسماء ملفاتها، والكود بضغطة
  onAll?: () => void;
}) {
  const [all, setAll] = useState(false);
  if (!files.length) return null;
  const sum = (key: 'added' | 'removed') => files.reduce((n, f) => n + (f.file[key] ?? 0), 0);
  const shown = all ? files : files.slice(0, FIRST);
  return (
    <section aria-label={tr('الملفات اللي تغيّرت', 'Files changed')} className="overflow-clip rounded-[16px] border border-line-strong bg-panel">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-card px-3.5 py-2 text-[13px]">
        <FileDiff size={15} className="shrink-0 text-sky" />
        <h3 className="font-medium text-ink">{files.length === 1 ? tr('الملف اللي تغيّر', 'File changed') : tr(`الملفات اللي تغيّرت: ${count(files.length, NOUNS.file)}`, `Files changed: ${count(files.length, NOUNS.file)}`)}</h3>
        <Delta added={sum('added')} removed={sum('removed')} />
        {onAll && <button type="button" onClick={onAll} className="ms-auto flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-sky transition-colors hover:bg-raised hover:text-sky-light"><GitCompareArrows size={13} />{tr(' كل التغييرات', ' All changes')}</button>}
      </header>
      <ul className="[&>li:last-child]:border-b-0">
        {shown.map(({ file, inside, edits }, i) => (
          <ChangeRow key={file.path} file={file} canOpen={inside} defaultOpen={latest && (files.length <= OPEN || i === 0)}>
            {edits.map((e) => (
              <div key={e.id} className="border-b border-dashed border-line-strong last:border-b-0">
                <Peek height={260}><DiffView hunks={e.view.hunks ?? []} path={file.path} truncated={e.view.truncated} /></Peek>
              </div>
            ))}
          </ChangeRow>
        ))}
      </ul>
      {shown.length < files.length && <button type="button" onClick={() => setAll(true)} className="w-full border-t border-line px-4 py-2 text-[13px] text-sky transition-colors hover:bg-raised/60 hover:text-sky-light">{tr('اعرض باقي الملفات (', 'Show the remaining files (')}{files.length - shown.length})</button>}
    </section>
  );
}, (a, b) => a.latest === b.latest && a.onAll === b.onAll && sameEdits(a.files, b.files));
