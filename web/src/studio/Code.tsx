// عرض الكود: ملف كامل بأرقام أسطره، وفرق (diff)، ومخرجات أمر. كله من اليسار لليمين
import { ChevronsUpDown, MessageSquarePlus } from 'lucide-react';
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { highlightHunk, highlightLines } from './highlight';
import { DIR, tr } from './lang';
import { languageOf } from './languages';
import type { Hunk } from './types';

const LINE = 20; // ارتفاع السطر بالبكسل، ثابت حتى نعرف مكان أي سطر بدون قياس
const CHUNK = 120;
const MAX_DIFF_LINES = 400;

// html من highlight.js: النص بيه مهرّب كله (شوف highlight.ts)
const Html = ({ html, className }: { html: string; className?: string }) => <code className={className} dangerouslySetInnerHTML={{ __html: html || ' ' }} />;

// ---- ملف ----
// مقسوم قطع، والمتصفح يرسم القطعة اللي تبين بس، فملف بآلاف الأسطر ينفتح مباشرة
export const FileCode = memo(function FileCode({ text, path, line, tick = 0 }: { text: string; path: string; line?: number; tick?: number }) {
  const lines = useMemo(() => highlightLines(text.replace(/\r\n/g, '\n').replace(/\n$/, ''), languageOf(path)), [text, path]);
  const marked = useRef<HTMLDivElement>(null);
  useEffect(() => {
    marked.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [line, path, tick]); // tick: نفس السطر انطلب مرة ثانية
  const chunks = useMemo(() => Array.from({ length: Math.ceil(lines.length / CHUNK) }, (_, i) => lines.slice(i * CHUNK, (i + 1) * CHUNK)), [lines]);
  const digits = `${Math.max(3, String(lines.length).length) + 1}ch`;
  return (
    <div dir="ltr" className="relative w-max min-w-full py-2 font-mono text-[12.5px]" style={{ lineHeight: `${LINE}px` }}>
      {line && line <= lines.length && (
        <div ref={marked} className="absolute inset-x-0 border-s-2 border-sky bg-sky/10" style={{ top: 8 + (line - 1) * LINE, height: LINE }} />
      )}
      {chunks.map((chunk, i) => (
        <div key={i} className="lazy-chunk relative flex" style={{ '--chunk-height': `${chunk.length * LINE}px` } as object}>
          <pre aria-hidden className="sticky start-0 shrink-0 select-none bg-panel pe-3 ps-2 text-end text-ink-subtle/60" style={{ minWidth: `calc(${digits} + 20px)` }}>
            {chunk.map((_, j) => i * CHUNK + j + 1).join('\n')}
          </pre>
          <pre className="pe-6 ps-1"><Html html={chunk.join('\n')} /></pre>
        </div>
      ))}
    </div>
  );
});

// ---- فرق ----
interface DiffLine {
  kind: ' ' | '+' | '-';
  old?: number;
  now?: number;
  html: string;
}

function diffLines(hunk: Hunk, language: string | undefined): DiffLine[] {
  const html = highlightHunk(hunk.lines, language);
  let old = hunk.oldStart ?? undefined;
  let now = hunk.newStart ?? undefined;
  return hunk.lines.map((text, i) => {
    const kind = (text[0] === '+' || text[0] === '-' ? text[0] : ' ') as DiffLine['kind'];
    const line: DiffLine = { kind, html: html[i], old: kind === '+' ? undefined : old, now: kind === '-' ? undefined : now };
    if (kind !== '+' && old !== undefined) old++;
    if (kind !== '-' && now !== undefined) now++;
    return line;
  });
}

const DIFF_STYLE = { ' ': '', '+': 'bg-sky/10', '-': 'bg-danger/10' };
const SIGN_STYLE = { ' ': 'text-ink-subtle/40', '+': 'text-sky', '-': 'text-danger' };
const SIGN = { ' ': ' ', '+': '+', '-': '−' };

// سطر بالفرق: رقمه بالملف الجديد، وإذا محذوف رقمه بالقديم
export interface DiffPoint {
  line: number;
  removed: boolean;
  code: string;
}
export const pointKey = (p: { line: number | null; removed: boolean }) => `${p.removed ? '-' : ''}${p.line}`;

// onLine: الأسطر تنضغط. marked: أسطر عليها ملاحظات. editor: يبين تحت سطره
interface DiffNotes {
  onLine?: (point: DiffPoint) => void;
  marked?: ReadonlySet<string>;
  editor?: { at: string; node: ReactNode } | null;
}

export const DiffView = memo(function DiffView({ hunks, path, truncated, onLine, marked, editor }: { hunks: Hunk[]; path: string; truncated?: boolean } & DiffNotes) {
  const [all, setAll] = useState(false);
  const language = languageOf(path);
  const total = hunks.reduce((n, h) => n + h.lines.length, 0);
  const shown = useMemo(() => {
    let left = all ? Infinity : MAX_DIFF_LINES;
    return hunks.flatMap((h) => {
      if (left <= 0) return [];
      const part = h.lines.length > left ? { ...h, lines: h.lines.slice(0, left) } : h;
      left -= part.lines.length;
      return [{ raw: part.lines, lines: diffLines(part, language) }];
    });
  }, [hunks, language, all]);
  const numbered = hunks.some((h) => h.oldStart !== null);
  if (!total) return <p className="px-4 py-3 text-[13px] text-ink-subtle">{tr('ما في أسطر تغيّرت (ممكن الصلاحيات أو الاسم بس).', 'No lines changed (maybe only permissions or the name).')}</p>;
  return (
    <div>
      <div dir="ltr" className="@container overflow-x-auto"><div className="w-max min-w-full py-1 font-mono text-[12.5px] leading-5">
        {shown.map((hunk, i) => (
          <div key={i}>
            {i > 0 && <div aria-hidden className="my-1 border-t border-dashed border-line-strong" />}
            {hunk.lines.map((l, j) => {
              const line = l.now ?? l.old;
              const point = line === undefined ? null : { line, removed: l.kind === '-', code: hunk.raw[j].slice(1) };
              const at = point && pointKey(point);
              return (
                <Fragment key={j}>
                  <div className={`group/line flex whitespace-pre ${DIFF_STYLE[l.kind]}`}>
                    {numbered && (onLine && point ? (
                      // بدون Tab: مئات الأسطر. ملاحظة الملف توصلها لوحة المفاتيح
                      <button type="button" tabIndex={-1} aria-label={tr(`ملاحظة على سطر ${line}`, `Note on line ${line}`)} title={tr('اكتب ملاحظة على هذا السطر', 'Write a note on this line')} onClick={() => onLine(point)} className={`relative w-11 shrink-0 cursor-pointer select-none pe-2 text-end hover:text-sky-light ${marked?.has(at!) ? 'bg-cerulean/40 text-white' : 'text-ink-subtle/50'}`}>
                        <span aria-hidden className="absolute inset-y-0 start-1 hidden items-center text-sky group-hover/line:flex"><MessageSquarePlus size={13} /></span>
                        {line}
                      </button>
                    ) : <span aria-hidden className="w-11 shrink-0 select-none pe-2 text-end text-ink-subtle/50">{line}</span>)}
                    <span className={`w-5 shrink-0 select-none text-center ${SIGN_STYLE[l.kind]}`}>{SIGN[l.kind]}</span>
                    <Html html={l.html} className="pe-6" />
                  </div>
                  {/* بعرض المعروض، مو بعرض أطول سطر */}
                  {editor && editor.at === at && <div dir={DIR} className="sticky start-0 w-[100cqw] whitespace-normal font-sans">{editor.node}</div>}
                </Fragment>
              );
            })}
          </div>
        ))}
      </div></div>
      {!all && total > MAX_DIFF_LINES && (
        <button type="button" onClick={() => setAll(true)} className="px-4 py-2 text-[13px] text-sky hover:text-sky-light">{tr('اعرض باقي الأسطر (', 'Show the remaining lines (')}{total - MAX_DIFF_LINES})</button>
      )}
      {truncated && <p className="px-4 py-2 text-xs text-ink-subtle">{tr('الفرق طويل، وباقيه ما ينعرض هنا. افتح الملف حتى تشوفه كامل.', "The diff is long, and the rest isn't shown here. Open the file to see all of it.")}</p>}
    </div>
  );
});

// ---- نص خام (مخرجات أمر، أو نتيجة أداة) ----
export function Output({ text, tone }: { text: string; tone?: 'error' }) {
  return (
    <pre dir="ltr" className={`whitespace-pre-wrap px-3.5 py-2.5 font-mono text-[12.5px] leading-5 wrap-anywhere ${tone === 'error' ? 'text-danger' : 'text-ink-muted'}`}>
      {text}
    </pre>
  );
}

// محتوى طويل ينعرض أوله، وزر يفتح الباقي. إذا كله يوسع، ما يبين زر
export function Peek({ children, height = 232, label = tr('اعرض الكل', 'Show all') }: { children: ReactNode; height?: number; label?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = inner.current!;
    const observer = new ResizeObserver(() => setTall(el.offsetHeight > height + 60)); // شوية زيادة ما تستاهل زر
    observer.observe(el);
    return () => observer.disconnect();
  }, [height]);
  const closed = tall && !open;
  return (
    <div className="relative">
      {/* التلاشي بقناع مو بلون، فيطلع صح فوق أي خلفية */}
      <div className="overflow-hidden" style={closed ? { maxHeight: height, maskImage: 'linear-gradient(#000 calc(100% - 80px), transparent)' } : undefined}>
        <div ref={inner}>{children}</div>
      </div>
      {closed && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center pb-2">
          <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1.5 rounded-full border border-line-bold bg-card px-3 py-1 text-xs text-ink-muted transition-colors hover:text-ink">
            <ChevronsUpDown size={12} /> {label}
          </button>
        </div>
      )}
    </div>
  );
}
