import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import { startTeam, type TeamFile } from './api';
import { canPickHandles, decodeUtf8, rememberHandles } from './fileHandles';
import { ErrorMessage, ScreenTitle, field, primaryButton } from './ui';

// نفس حدود السيرفر (lib/team.js و lib/teamFiles.js)
const SIZES = [1, 2, 3, 4, 5];
const MAX_TURNS = 10;
const MAX_FILES = 20;
const MAX_FILE_CHARS = 50_000;
const MAX_TOTAL_CHARS = 150_000;

const formatChars = (n: number) => `${n.toLocaleString('ar')} حرف`;
const membersLabel = (n: number) => (n === 1 ? 'عضو واحد' : n === 2 ? 'عضوين' : `${n} أعضاء`);

// يقرا ملف واحد كنص، أو يرجع ليش ما ينضاف. الحجم بالبايت يتفحص قبل القراءة: الحرف أقصى شي 3 بايت،
// فالأكبر من 4 أضعاف الحد أكيد يعدّيه، وما نقراه أصلًا (الملف الضخم يعلّق الصفحة)
async function readText(file: File): Promise<{ content: string } | { problem: string }> {
  const tooBig = `أكبر من ${formatChars(MAX_FILE_CHARS)}`;
  if (file.size > MAX_FILE_CHARS * 4) return { problem: tooBig };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    // مثل مجلد مسحوب: ما ينقرا، والملفات الثانية وياه تكمل
    return { problem: 'ما ينقرا (إذا مجلد، اسحب الملفات اللي بيه)' };
  }
  // بالضبط مثل ما بالملف، حتى الكتابة عليه بعدين ما تخرّب شي
  const content = decodeUtf8(bytes);
  if (content === null) return { problem: 'مو UTF-8 (لازم ينحفظ بترميز UTF-8)' };
  if (content.includes('\u0000')) return { problem: 'مو ملف نص' };
  if (content.length > MAX_FILE_CHARS) return { problem: tooBig };
  return { content };
}

// ملف بالقائمة. handle (بـ Chrome و Edge): مقبض الملف بالجهاز، حتى التعديل ينكتب عليه بعدين. ما ينرسل للسيرفر
type ListedFile = TeamFile & { handle?: FileSystemFileHandle };
type Picked = { file: File; handle?: FileSystemFileHandle };

// الفريق: شنو تريد، ومنو بالفريق، وشنو يشتغل عليه. التنفيذ يفتح مباشرة
export default function Team({ onCreated }: { onCreated: (runId: string) => void }) {
  const [goal, setGoal] = useState('');
  const [size, setSize] = useState(3);
  const [files, setFiles] = useState<ListedFile[]>([]);
  const [github, setGithub] = useState('');
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // نفس القائمة، بس تتغير فورًا (مو بعد الـ render): إضافتين بنفس الوقت (سحب ملفات وغيرها بعدها تنقرا)
  // كل وحدة تفحص الحدود على آخر قائمة، فما يعدّون الحد سوا
  const filesRef = useRef<ListedFile[]>([]);
  function changeFiles(next: ListedFile[]) {
    filesRef.current = next;
    setFiles(next);
  }

  // ملف ينفلت برا مربع السحب: بدون هذا المتصفح يفتحه بمكان الصفحة، ويضيع النموذج.
  // بس للملفات: سحب نص داخل الحقول يبقى يشتغل
  useEffect(() => {
    const stop = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  // الملفات تنقرا بالمتصفح كنص، ونفس فحوصات السيرفر قبل ما تنضاف.
  // القراءة أول، وبعدها الحدود كلها مرة وحدة بدون أي انتظار بالنص. earlier: مشاكل قبل القراءة (مثل ملف ما انفتح)
  async function addFiles(picked: Picked[], earlier: string[] = []) {
    const read = [];
    for (const { file, handle } of picked) read.push({ name: file.name, handle, result: await readText(file) });

    const current = filesRef.current;
    const added: ListedFile[] = [];
    const problems = [...earlier];
    let total = current.reduce((sum, f) => sum + f.content.length, 0);
    for (const { name, handle, result } of read) {
      if ('problem' in result) problems.push(`${name}: ${result.problem}`);
      // التعديل يرجع بالاسم، فكل اسم مرة وحدة (نفس السيرفر)
      else if ([...current, ...added].some((f) => f.name === name)) problems.push(`${name}: فيه ملف بنفس الاسم`);
      else if (current.length + added.length >= MAX_FILES) problems.push(`${name}: أقصى شي ${MAX_FILES} ملف`);
      else if (total + result.content.length > MAX_TOTAL_CHARS) problems.push(`${name}: المجموع يعدّي ${formatChars(MAX_TOTAL_CHARS)}`);
      else {
        added.push({ name, content: result.content, handle });
        total += result.content.length;
      }
    }
    changeFiles([...current, ...added]);
    setFileErrors(problems);
  }

  // بـ Chrome و Edge: مقبض لكل ملف مسحوب. لازم ينطلب هسه، قبل أي انتظار (بعدها dataTransfer يفرغ)
  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    const handles = [...event.dataTransfer.items]
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFileSystemHandle?.().catch(() => null) ?? null);
    Promise.all(handles).then((found) =>
      addFiles(files.map((file, i) => {
        const handle = found[i];
        return { file, handle: handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined };
      })),
    );
  }

  // اختيار بنافذة الملفات مع مقابض (Chrome و Edge). إذا انسكرت النافذة بدون اختيار ما يصير شي،
  // وإذا المتصفح منعها (مثلًا الصفحة داخل إطار) تطلع رسالة، والسحب يبقى يشتغل
  async function pick() {
    let handles: FileSystemFileHandle[];
    try {
      handles = await window.showOpenFilePicker!({ multiple: true });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setFileErrors([`ما انفتحت نافذة الملفات (${err instanceof Error ? err.message : String(err)}). اسحب الملفات للمربع.`]);
      }
      return;
    }
    const picked: Picked[] = [];
    const problems: string[] = [];
    for (const handle of handles) {
      try {
        picked.push({ file: await handle.getFile(), handle });
      } catch {
        problems.push(`${handle.name}: ما ينقرا`);
      }
    }
    addFiles(picked, problems);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      // المقابض تبقى بالمتصفح: السيرفر ياخذ الاسم والمحتوى بس
      const { runId } = await startTeam({ goal, size, files: files.map(({ name, content }) => ({ name, content })), github: github.trim() });
      rememberHandles(runId, files.map((f) => f.handle));
      onCreated(runId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSending(false);
    }
  }

  return (
    <>
      <ScreenTitle title="الفريق">
        اكتب شنو تريد واختار كم عضو. القائد يسوي دور لكل عضو، ويوزع عليهم الشغل لحد ما يخلص.
      </ScreenTitle>

      {/* بطاقة وحدة بثلاث أسئلة: شنو تريد، منو بالفريق، شنو يشتغل عليه */}
      <form onSubmit={submit} className="divide-y divide-line rounded-[20px] border border-line bg-card">
        <Part title="شنو تريد؟" htmlFor="team-goal">
          {/* dir="auto": الكود ورسائل الخطأ تنكتب من اليسار */}
          <textarea
            id="team-goal"
            dir="auto"
            rows={4}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="مثلًا: صلّح الدالة حتى ترجع 0 للنص الفارغ، واكتب حالات اختبار إلها"
            className={`${field} resize-y text-[15px]`}
          />
        </Part>

        <Part title="منو بالفريق؟">
          <Seats size={size} onChange={setSize} />
          <p className="text-[13px] leading-6 text-ink-muted">
            الأعضاء <span className="font-display text-base text-white">{size}</span>، والقائد يسمّي دور كل واحد لما يبدأ الشغل.
          </p>
        </Part>

        <Part title="شنو يشتغل عليه؟" note="اختياري">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            // الدخول على عنصر داخل المربع (النص أو ملف) مو خروج: بدون هذا الإطار يرمش
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={drop}
            className={`rounded-2xl border border-dashed px-4 py-4 transition-colors ${
              dragging ? 'border-sky bg-cerulean/10' : 'border-line-bold'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <FileGlyph />
              <p className="text-sm text-ink-muted">
                اسحب ملفات هنا، أو{' '}
                {canPickHandles() ? (
                  // نافذة الملفات مع مقابض: التعديل يقدر ينكتب على نفس الملف بعدين
                  <button type="button" onClick={pick} className={pickLink}>اختارها</button>
                ) : (
                  // الـ label للـ input المخفي: الكيبورد يوصل للـ input، والإطار يبين على الكلمة
                  <label className={`cursor-pointer ${pickLink} has-focus-visible:outline-2 has-focus-visible:outline-sky`}>
                    اختارها
                    <input
                      type="file"
                      multiple
                      onChange={(e) => {
                        addFiles([...(e.target.files ?? [])].map((file) => ({ file })));
                        e.target.value = ''; // حتى نفس الملف ينختار مرة ثانية بعد ما ينشال
                      }}
                      className="sr-only"
                    />
                  </label>
                )}
              </p>
              <p className="text-xs text-ink-subtle sm:ms-auto">
                نص أو كود، لحد {MAX_FILES} ملف و{formatChars(MAX_TOTAL_CHARS)}
              </p>
            </div>

            {files.length > 0 && (
              <ul className="mt-3.5 flex flex-wrap gap-2" aria-label="الملفات المختارة">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex max-w-full items-center gap-2 rounded-lg border border-line-strong bg-raised py-1 ps-3 pe-1">
                    <code dir="ltr" className="truncate font-mono text-[13px]">{f.name}</code>
                    <span className="shrink-0 text-[11px] text-ink-subtle">{formatChars(f.content.length)}</span>
                    <button
                      type="button"
                      onClick={() => changeFiles(filesRef.current.filter((_, j) => j !== i))}
                      aria-label={`شيل ${f.name}`}
                      className="flex size-6 shrink-0 items-center justify-center rounded-md text-xs text-ink-subtle transition-colors hover:bg-danger/15 hover:text-danger"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canPickHandles() && (
            <p className="text-xs leading-5 text-ink-subtle">
              لما يخلص الفريق، التعديل على الملفات ينعرض سطر بسطر، وينكتب على نفس الملف بالجهاز بزر بس.
            </p>
          )}
          {fileErrors.length > 0 && (
            <ul role="alert" className="space-y-0.5 text-xs text-danger">
              {fileErrors.map((p, i) => <li key={i} dir="auto">✕ {p}</li>)}
            </ul>
          )}

          <div className="space-y-1.5">
            <label htmlFor="team-github" className="block text-[13px] text-ink-muted">رابط GitHub</label>
            <div dir="ltr" className="relative">
              <GithubGlyph />
              <input
                id="team-github"
                type="text"
                inputMode="url"
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                placeholder="https://github.com/owner/repo"
                className={`${field} ps-10 font-mono text-[13px]`}
              />
            </div>
            <p className="text-xs leading-5 text-ink-subtle">
              ريبو عام: رابط ملف أو مجلد أو الريبو كله. ينقرا بس، وما ينرفع عليه أي تعديل.
            </p>
          </div>
        </Part>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          {error && <ErrorMessage message={error} />}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <button type="submit" disabled={sending || !goal.trim()} className={primaryButton}>
              {sending ? (github.trim() ? 'جاري قراءة GitHub…' : 'جاري الإرسال…') : '▶ شغّل الفريق'}
            </button>
            <div className="min-w-0 flex-[1_1_260px] space-y-0.5 text-xs leading-5">
              <p className="text-ink-subtle">أقصى شي {MAX_TURNS} جولات، وكل جولة تكلّف استدعاء أو اثنين لـ Claude. الفريق يكتب الكود ويحلله، وما ينفّذه.</p>
              <p className="text-rose-light">لا تحطون مفاتيح أو كلمات سر: النص والملفات تروح لـ Claude وتنحفظ بـ runs/.</p>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}

const pickLink = 'text-sky underline decoration-sky/40 underline-offset-4 hover:decoration-sky';

// جزء من النموذج: عنوانه سؤال، وتحته الحقول
function Part({ title, note, htmlFor, children }: { title: string; note?: string; htmlFor?: string; children: ReactNode }) {
  const heading = (
    <>
      {title}
      {note && <span className="ms-2 text-xs font-normal text-ink-subtle">{note}</span>}
    </>
  );
  return (
    <section className="space-y-3.5 px-5 py-5 sm:px-6">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="block text-[15px] font-semibold">{heading}</label>
      ) : (
        <h2 className="text-[15px] font-semibold">{heading}</h2>
      )}
      {children}
    </section>
  );
}

// اختيار العدد كمقاعد: القائد وردي ثابت، وبعده خمس مقاعد، والمختارة تتعبى أزرق
function Seats({ size, onChange }: { size: number; onChange: (n: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span className="flex items-center gap-2">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-neon-rose text-base font-bold text-jet shadow-[0_0_0_5px_color-mix(in_srgb,var(--color-neon-rose)_14%,transparent)]">
          L
        </span>
        <span className="text-[13px] font-semibold text-rose-light">القائد</span>
      </span>
      <span aria-hidden className="hidden h-px w-5 bg-line-bold sm:block" />
      <div role="group" aria-label="عدد الأعضاء" className="flex flex-wrap gap-2.5">
        {SIZES.map((n) => {
          const filled = n <= size;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              aria-pressed={n === size}
              aria-label={membersLabel(n)}
              className={`flex size-12 items-center justify-center rounded-full border-2 transition-[background-color,border-color,color,transform] duration-200 active:scale-95 ${
                filled
                  ? 'border-cerulean bg-cerulean/25 text-sky-light'
                  : 'border-dashed border-line-bold text-ink-subtle hover:border-sky hover:text-sky'
              }`}
            >
              {filled ? <PersonGlyph /> : <span aria-hidden className="text-lg leading-none">+</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const PersonGlyph = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
    <circle cx="10" cy="6.5" r="3.5" />
    <path d="M3.5 17c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5z" />
  </svg>
);

const FileGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" className="shrink-0 stroke-sky" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M12 17v-6m-3 3 3-3 3 3" />
  </svg>
);

// شعار GitHub داخل الحقل، من اليسار لأن الرابط ينكتب من اليسار
const GithubGlyph = () => (
  <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 fill-ink-subtle">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);
