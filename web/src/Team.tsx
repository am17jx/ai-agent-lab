import { useState, type ChangeEvent, type FormEvent } from 'react';
import { startTeam, type TeamFile } from './api';
import { ErrorMessage, ScreenTitle, card, choice, dashedButton, field, iconButton, labelText, primaryButton } from './ui';

// نفس حدود السيرفر (lib/team.js و lib/teamFiles.js)
const SIZES = [1, 2, 3, 4, 5];
const MAX_TURNS = 10;
const MAX_FILES = 20;
const MAX_FILE_CHARS = 50_000;
const MAX_TOTAL_CHARS = 150_000;

const formatChars = (n: number) => `${n.toLocaleString('ar')} حرف`;

// الفريق: تكتب شنو تريد وتختار كم عضو، وتضيف ملفات أو رابط GitHub يشتغل عليها. التنفيذ يفتح مباشرة
export default function Team({ onCreated }: { onCreated: (runId: string) => void }) {
  const [goal, setGoal] = useState('');
  const [size, setSize] = useState(3);
  const [files, setFiles] = useState<TeamFile[]>([]);
  const [github, setGithub] = useState('');
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalChars = files.reduce((sum, f) => sum + f.content.length, 0);

  // الملفات تنقرا بالمتصفح كنص، ونفس فحوصات السيرفر قبل ما تنضاف
  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = [...(event.target.files ?? [])];
    event.target.value = ''; // حتى نفس الملف ينختار مرة ثانية بعد ما ينشال
    const added: TeamFile[] = [];
    const problems: string[] = [];
    let total = totalChars;
    for (const file of picked) {
      const content = await file.text();
      if (content.includes('\u0000')) problems.push(`${file.name}: مو ملف نص`);
      else if (content.length > MAX_FILE_CHARS) problems.push(`${file.name}: أكبر من ${formatChars(MAX_FILE_CHARS)}`);
      else if (files.length + added.length >= MAX_FILES) problems.push(`${file.name}: أقصى شي ${MAX_FILES} ملف`);
      else if (total + content.length > MAX_TOTAL_CHARS) problems.push(`${file.name}: المجموع يعدّي ${formatChars(MAX_TOTAL_CHARS)}`);
      else {
        added.push({ name: file.name, content });
        total += content.length;
      }
    }
    setFiles((prev) => [...prev, ...added]);
    setFileErrors(problems);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const { runId } = await startTeam({ goal, size, files, github: github.trim() });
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

      <form onSubmit={submit} className={`${card} flex flex-col gap-5`}>
        <div className="space-y-1.5">
          <label htmlFor="team-goal" className={labelText}>شنو تريد؟</label>
          {/* dir="auto": الكود ورسائل الخطأ تنكتب من اليسار */}
          <textarea id="team-goal" dir="auto" rows={5} value={goal} onChange={(e) => setGoal(e.target.value)} className={`${field} resize-y`} />
        </div>

        <div className="space-y-1.5">
          <p id="team-size" className={labelText}>عدد الأعضاء</p>
          <div role="group" aria-labelledby="team-size" className="flex w-fit gap-1 rounded-[14px] border border-line bg-jet p-1">
            {SIZES.map((n) => (
              <button key={n} type="button" onClick={() => setSize(n)} aria-pressed={n === size} className={`min-w-11 ${choice(n === size)}`}>
                {n}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-subtle">
            القائد مو منهم. أقصى شي {MAX_TURNS} جولات، وكل جولة استدعاء أو اثنين لـ Claude: أبطأ وأكلف من workflow عادي. والفريق ما ينفّذ كود، بس يكتبه ويحلله.
          </p>
        </div>

        <div className="space-y-2">
          <p className={labelText}>الملفات (اختياري)</p>
          {files.length > 0 && (
            <ul className="space-y-1.5" aria-label="الملفات المختارة">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-xl border border-line bg-raised px-3.5 py-2">
                  <code dir="ltr" className="min-w-0 flex-1 truncate text-right font-mono text-[13px]">{f.name}</code>
                  <span className="shrink-0 text-xs text-ink-subtle">{formatChars(f.content.length)}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                    aria-label={`شيل ${f.name}`}
                    className={`${iconButton} size-8 shrink-0 text-danger`}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {/* زر الاختيار label للـ input المخفي، فيشتغل بالكيبورد من الـ input نفسه */}
          <label className={`inline-block cursor-pointer border-line-bold text-ink-subtle hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-sky ${dashedButton}`}>
            + أضف ملفات
            <input type="file" multiple onChange={addFiles} className="sr-only" />
          </label>
          {fileErrors.length > 0 && (
            <ul role="alert" className="space-y-0.5 text-xs text-danger">
              {fileErrors.map((p) => <li key={p} dir="auto">✕ {p}</li>)}
            </ul>
          )}
          <p className="text-xs text-ink-subtle">
            ملفات نص أو كود: أقصى شي {MAX_FILES} ملف، و{formatChars(MAX_FILE_CHARS)} للملف، و{formatChars(MAX_TOTAL_CHARS)} للكل. محتواها يروح لكل عضو بكل مهمة.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="team-github" className={labelText}>رابط GitHub (اختياري)</label>
          <input
            id="team-github"
            dir="ltr"
            type="text"
            inputMode="url"
            value={github}
            onChange={(e) => setGithub(e.target.value)}
            placeholder="https://github.com/owner/repo"
            className={`${field} text-left font-mono`}
          />
          <p className="text-xs text-ink-subtle">
            ريبو عام بس: رابط ملف، أو مجلد، أو الريبو كله (ياخذ ملفات النص لحد الحد، بعد الملفات المرفوعة). قراءة بس: ما ينرفع أي تعديل.
          </p>
        </div>

        <p className="text-xs text-rose-light">لا تلصقوا ولا ترفعوا مفاتيح أو كلمات سر: النص والملفات تروح لـ Claude وتنحفظ بـ runs/.</p>
        {error && <ErrorMessage message={error} />}
        <button type="submit" disabled={sending || !goal.trim()} className={`self-start ${primaryButton}`}>
          {sending ? (github.trim() ? 'جاري قراءة GitHub…' : 'جاري الإرسال…') : '▶ شغّل الفريق'}
        </button>
      </form>
    </>
  );
}
