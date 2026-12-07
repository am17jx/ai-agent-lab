import { useMemo, useState } from 'react';
import type { TeamEdit, TeamFile } from './api';
import { codePoint, countHidden, diffLines, sideBySide, splitHidden, withContext, type Side, type Skip, type SplitRow } from './diffLines';
import { download, handleAt, writeToDevice } from './fileHandles';
import { lineKind } from './lineKind';
import { ErrorMessage, primaryButton, quietButton } from './ui';

// الملفات اللي تغيّرت بشغل الفريق: «قبل» و«بعد» جنب بعض، وزر يكتب كل ملف على نفس الملف بالجهاز (قرار إنسان، فوردي)
export default function TeamEdits({ runId, edits, originals, error, hasRaw }: {
  runId: string;
  edits: TeamEdit[];
  originals: TeamFile[];
  error?: string;
  hasRaw: boolean;
}) {
  if (error) {
    const raw = hasRaw ? '، ورد المحرر كامل بـ «المخرج (output)» تحت' : '';
    return <ErrorMessage message={`ما انكتبت الملفات بعد التعديل (${error}). نتيجة الفريق فوق${raw}، والتعديل ينتسخ باليد.`} />;
  }
  if (edits.length === 0) return null;
  return (
    <section aria-label="التعديلات على الملفات" className="space-y-3">
      <div>
        <h3 className="text-[15px] font-semibold text-rose-light">التعديلات على الملفات ({edits.length})</h3>
        <p className="mt-0.5 text-xs text-ink-subtle">ما ينكتب شي على الجهاز إلا بزر الملف. بكل ملف «قبل التعديل» و«بعد التعديل»: الأحمر انحذف، والأزرق انضاف، والتظليل الأقوى هو اللي تغيّر داخل السطر.</p>
      </div>
      {edits.map((edit, i) => {
        // الأسماء ما تتكرر (السيرفر يرفض المكرر)، ورقم الملف هو اللي يجيب مقبضه
        const index = originals.findIndex((f) => f.name === edit.name);
        return <EditCard key={`${edit.name}-${i}`} runId={runId} edit={edit} index={index} original={originals[index]?.content ?? ''} />;
      })}
    </section>
  );
}

type WriteState = { kind: 'idle' | 'writing' | 'written' } | { kind: 'failed'; message: string };

function EditCard({ runId, edit, index, original }: { runId: string; edit: TeamEdit; index: number; original: string }) {
  const [state, setState] = useState<WriteState>({ kind: 'idle' });
  const handle = handleAt(runId, index);
  const lines = useMemo(() => diffLines(original, edit.content), [original, edit.content]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'del').length;
  const rows = useMemo(() => withContext(sideBySide(lines)), [lines]);
  // BOM أو حرف مخفي كان بالأصل ما ينحسب: بس اللي أضافه التعديل
  const addedHidden = countHidden(edit.content) - countHidden(original);

  async function write() {
    setState({ kind: 'writing' });
    try {
      await writeToDevice(handle!, original, edit.content);
      setState({ kind: 'written' });
    } catch (err) {
      setState({ kind: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div className="@container space-y-3 rounded-[14px] border border-neon-rose/45 bg-rose-night p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <code dir="ltr" className="font-mono text-sm text-ink">{edit.name}</code>
        <span dir="ltr" className="font-mono text-xs">
          <span className="text-sky-light">+{added}</span> <span className="text-danger">−{removed}</span>
        </span>
      </div>
      <BeforeAfter rows={rows} prose={PROSE_FILE.test(edit.name)} />
      {addedHidden > 0 && (
        <p role="alert" className="text-sm leading-6 text-danger">
          ⚠ التعديل أضاف {addedHidden} حرف ما ينشاف (معلّم بالأحمر بالعرض). ممكن يخلي الكود يبين غير ما هو، فلازم ينراجع قبل الكتابة.
        </p>
      )}
      {state.kind === 'failed' && <ErrorMessage message={state.message} />}
      <div className="flex flex-wrap items-center gap-2.5">
        {handle && state.kind === 'written' && <span role="status" className="text-sm text-sky">✓ انكتب على الملف بالجهاز</span>}
        {handle && state.kind !== 'written' && (
          <button onClick={write} disabled={state.kind === 'writing'} className={primaryButton}>
            {state.kind === 'writing' ? 'جاري الكتابة…' : 'اكتب على الملف'}
          </button>
        )}
        <button onClick={() => download(edit.name, edit.content)} className={quietButton}>نزّل الملف</button>
        {!handle && (
          <span className="text-xs leading-5 text-ink-subtle">
            الكتابة المباشرة بس لملف انختار أو انسحب من الجهاز بـ Chrome أو Edge، وبنفس الصفحة (بدون إعادة تحميل). هنا ينزل ويتبدّل باليد.
          </span>
        )}
      </div>
    </div>
  );
}

// «قبل» و«بعد»: بالعرض الواسع عمودين («قبل» يمين)، وكل سطر مقابل نسخته.
// بالضيق «قبل» فوق و«بعد» جوه. السطور اللي ما تغيّرت تنطوي
// ملف نص (مو كود): السطر العربي يمشي من اليمين، مثل المحادثة. بالكود كل السطور من اليسار مثل أي محرر
const PROSE_FILE = /\.(md|markdown|txt)$/i;

const SIDES = [
  { key: 'before', title: 'قبل التعديل' },
  { key: 'after', title: 'بعد التعديل' },
] as const;

function BeforeAfter({ rows, prose }: { rows: (SplitRow | Skip)[]; prose: boolean }) {
  const box = 'overflow-auto rounded-xl border border-line bg-jet font-mono text-xs leading-relaxed';
  return (
    <>
      <div className={`hidden max-h-[480px] @2xl:block ${box}`}>
        <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-line bg-jet font-sans text-[11px] text-ink-subtle">
          {SIDES.map(({ key, title }, k) => (
            <p key={key} className={`px-3 py-1.5 ${k > 0 ? 'border-s border-line' : ''}`}>{title}</p>
          ))}
        </div>
        {rows.map((row, i) =>
          row.kind === 'skip' ? (
            <SkipLine key={i} count={row.count} />
          ) : (
            <div key={i} className="grid grid-cols-2">
              <Cell side={row.before} changed={row.kind === 'change'} which="before" prose={prose} />
              <div className="border-s border-line">
                <Cell side={row.after} changed={row.kind === 'change'} which="after" prose={prose} />
              </div>
            </div>
          ),
        )}
      </div>
      <div className="space-y-3 @2xl:hidden">
        {SIDES.map(({ key, title }) => (
          <div key={key}>
            <p className="mb-1 text-[11px] text-ink-subtle">{title}</p>
            <div className={`max-h-[320px] py-1 ${box}`}>
              {rows.map((row, i) =>
                row.kind === 'skip' ? (
                  <SkipLine key={i} count={row.count} />
                ) : (
                  row[key] && <Cell key={i} side={row[key]} changed={row.kind === 'change'} which={key} prose={prose} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function SkipLine({ count }: { count: number }) {
  return <p className="border-y border-line/60 px-3 py-1 text-center font-sans text-ink-subtle">⋯ {count} سطر ما تغيّر</p>;
}

// سطر بجهة وحدة: رقمه، ونصه، واللي تغيّر داخله بـ <mark>. null = ما إله سطر بهالجهة (فراغ مقابل)
function Cell({ side, changed, which, prose }: { side: Side; changed: boolean; which: 'before' | 'after'; prose: boolean }) {
  if (!side) return <div aria-hidden className="h-full bg-line/25" />;
  const before = which === 'before';
  const tone = !changed ? 'text-ink-muted' : before ? 'bg-danger/10 text-danger' : 'bg-sky/10 text-sky-light';
  return (
    <div dir="ltr" className={`flex h-full ${tone}`}>
      <span aria-hidden className="w-10 shrink-0 select-none text-end text-ink-subtle">{side.no}</span>
      <p dir={prose && lineKind(side.text) === 'rtl' ? 'rtl' : 'ltr'} className="min-w-0 flex-1 whitespace-pre-wrap break-all px-3">
        {changed && <span className="sr-only">{before ? 'انحذف: ' : 'انضاف: '}</span>}
        {side.parts
          ? side.parts.map((part, k) =>
              part.changed ? (
                <mark key={k} className={`rounded-sm text-inherit ${before ? 'bg-danger/35' : 'bg-sky/35'}`}>
                  <Visible text={part.text} />
                </mark>
              ) : (
                <Visible key={k} text={part.text} />
              ),
            )
          : side.text ? <Visible text={side.text} /> : ' '}
      </p>
    </div>
  );
}

// النص، والحرف اللي ما ينشاف علامة حمرة برقمه (مثل ‹U+202E›) بدل ما ينطبع ويغيّر شكل السطر
function Visible({ text }: { text: string }) {
  return splitHidden(text).map((piece, i) =>
    piece.hidden ? (
      <span key={i} dir="ltr" title="حرف ما ينشاف" className="mx-px rounded-sm bg-danger/25 px-0.5 font-sans text-[10px] text-danger">
        ‹{codePoint(piece.text)}›
      </span>
    ) : (
      piece.text
    ),
  );
}
