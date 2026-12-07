import type { TeamMember, TeamMessage } from './api';
import { lineKind } from './lineKind';

// ألوان الأعضاء بالترتيب، والقائد وردي
const MEMBER_COLORS = ['bg-sky', 'bg-sky-light', 'bg-[#9FA8FF]'];

function Avatar({ id, color }: { id: string; color: string }) {
  // team_lead ← L، و tester ← T
  const initial = id.replace(/^team_/, '').charAt(0).toUpperCase();
  return (
    <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-full text-xs font-semibold text-jet ${color}`}>
      {initial}
    </span>
  );
}

// الفريق: الأعضاء وأدوارهم (القائد سوّاها)، والمحادثة مثل الدردشة (القائد يمين والأعضاء يسار)، ومنو يشتغل هسه
export default function TeamChat({ messages, lead, members, maxTurns, editor, files, skippedFiles, running }: {
  messages: TeamMessage[];
  lead: string;
  members: TeamMember[];
  maxTurns: number;
  editor?: string;
  files: { name: string; chars: number }[];
  skippedFiles: number;
  running: boolean;
}) {
  const ids = members.map((m) => m.id);
  const colorOf = (id: string) => (id === lead ? 'bg-neon-rose' : MEMBER_COLORS[ids.indexOf(id) % MEMBER_COLORS.length] ?? 'bg-line-bold');
  const last = messages.at(-1);
  // إذا آخر رسالة مهمة من القائد لعضو، العضو يشتغل. وبعد done المحرر يكتب الملفات (إذا فيه ملفات).
  // غير هيج القائد يقرر (أو يسوي الأدوار بالبداية)
  const busy = !running ? null : last?.from === lead ? (last.to === 'done' ? editor ?? null : last.to) : lead;
  // كل قرار من القائد جولة، وكذلك الملاحظة على next غلط. وإذا القائد يقرر هسه، فهاي جولة جديدة
  const decisions = messages.filter((m) => m.from === lead || m.from === 'system').length;
  const turn = decisions + (busy === lead && members.length > 0 ? 1 : 0);

  function stateOf(id: string) {
    if (id === busy) return { label: id === lead ? 'القائد · يقرر هسه' : 'يشتغل هسه', style: 'text-sky-light' };
    if (id === lead) return { label: 'القائد', style: 'text-rose-light' };
    return { label: messages.some((m) => m.from === id) ? 'اشتغل' : 'ينتظر', style: 'text-ink-subtle' };
  }
  const roster = [{ id: lead, role: 'يسوي الأدوار ويقرر منو يشتغل بكل جولة' }, ...members];
  const turnAt = (index: number) => messages.slice(0, index + 1).filter((m) => m.from === lead || m.from === 'system').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[13px] text-ink-muted">
          {members.length === 0 ? (
            // ما فيه أعضاء: القائد بعده يسوي الأدوار، أو فشل بيها (الخطأ تحت)، فما بدأت أي جولة
            running ? 'القائد يسوي أدوار الفريق' : 'ما انسوت أدوار الفريق، فما بدأت أي جولة'
          ) : (
            <>
              الجولة <span className="font-display text-base text-white">{turn}</span> من <span className="font-display">{maxTurns}</span>
            </>
          )}
        </p>
        <p className="text-xs text-ink-subtle">الفريق يكتب الكود ويحلله، وما ينفّذه.</p>
      </div>

      {files.length > 0 && (
        // المحتوى نفسه بـ «المدخل (input)» تحت
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
          <span>الملفات ({files.length}):</span>
          {/* ملفين ممكن بنفس الاسم (مرفوع، ومن GitHub) */}
          {files.map((f, i) => (
            <code key={`${f.name}-${i}`} dir="ltr" title={`${f.chars.toLocaleString('ar')} حرف`} className="rounded-lg border border-line bg-raised px-2 py-0.5 font-mono text-ink-muted">
              {f.name}
            </code>
          ))}
          {skippedFiles > 0 && <span>و {skippedFiles} ملف من GitHub ما انأخذ (الحد، أو نفس اسم ملف مرفوع)</span>}
        </div>
      )}

      <ul className="flex flex-wrap gap-2.5" aria-label="الفريق">
        {roster.map(({ id, role }) => {
          const state = stateOf(id);
          return (
            <li
              key={id}
              className={`flex min-w-0 flex-[1_1_220px] items-start gap-2.5 rounded-[14px] border bg-raised px-3.5 py-2.5 ${
                id === busy ? 'border-sky ring-[3px] ring-sky/15' : 'border-line'
              }`}
            >
              <Avatar id={id} color={colorOf(id)} />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <code dir="ltr" className="font-mono text-[13px]">{id}</code>
                  <span className={`text-xs ${state.style}`}>{state.label}</span>
                </div>
                <p dir="auto" className="text-xs leading-relaxed text-ink-subtle">{role}</p>
              </div>
            </li>
          );
        })}
      </ul>

      <ol className="flex flex-col gap-2.5" aria-label="محادثة الفريق">
        {messages.map((m, i) => [
          // كل قرار من القائد (أو ملاحظة على قرار غلط) يبدأ جولة جديدة: خط برقمها
          (m.from === lead || m.from === 'system') && <TurnMarker key={`turn-${i}`} n={turnAt(i)} />,
          m.from === lead && m.to === 'done' ? (
            // آخر قرار: النتيجة النهائية، بطاقة كاملة مو فقاعة
            <li key={i} className="animate-screen rounded-2xl border border-neon-rose/45 bg-rose-night p-4 sm:p-5">
              <div className="mb-2 flex items-center gap-2">
                <Avatar id={lead} color={colorOf(lead)} />
                <span className="text-sm font-semibold text-rose-light">النتيجة</span>
                <code dir="ltr" className="font-mono text-xs text-ink-subtle">{lead}</code>
              </div>
              <BidiText text={m.text} className="text-[15px] leading-[1.9] text-ink" />
            </li>
          ) : m.from === 'system' ? (
            // ملاحظة من المنصة (مثل next غير مسموح): بالنص، مو من أحد
            <li key={i} className="animate-screen rounded-xl border border-dashed border-line-bold px-3.5 py-2 text-center text-xs text-ink-subtle">
              {m.text}
            </li>
          ) : (
            <li key={i} className={`animate-screen flex ${m.from === lead ? 'justify-start' : 'justify-end'}`}>
              <div
                className={`min-w-0 max-w-[88%] rounded-2xl border px-4 py-3 sm:max-w-[78%] ${
                  m.from === lead ? 'border-rose-line bg-rose-night' : 'border-sky-deep bg-sky-night'
                }`}
              >
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <Avatar id={m.from} color={colorOf(m.from)} />
                  <code dir="ltr" className="font-mono text-[13px]">{m.from}</code>
                  {m.from === lead && <code dir="ltr" className="font-mono text-xs text-rose-light">→ {m.to}</code>}
                </div>
                <BidiText text={m.text} className="text-sm leading-[1.8] text-ink-muted" />
              </div>
            </li>
          ),
        ])}
      </ol>

      {busy && (
        <p role="status" className="flex items-center gap-2.5 rounded-[14px] border border-dashed border-sky-deep px-4 py-3 text-[13px] text-sky-light">
          <span aria-hidden className="inline-flex gap-1">
            <span className="size-1.5 animate-pulse rounded-full bg-sky" />
            <span className="size-1.5 animate-pulse rounded-full bg-sky opacity-60" />
            <span className="size-1.5 animate-pulse rounded-full bg-sky opacity-30" />
          </span>
          <code dir="ltr" className="font-mono">{busy}</code>
          {busy === editor ? 'يكتب الملفات بعد التعديل…' : busy !== lead ? 'يشتغل على المهمة…' : members.length === 0 ? 'يسوي أدوار الفريق…' : 'يقرر الخطوة الجاية…'}
        </p>
      )}
    </div>
  );
}

// text ممكن يكون null بسجلات قديمة (قبل ما يرفض الفريق task أو result فاضي)
function BidiText({ text, className }: { text: string | null; className: string }) {
  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {String(text ?? '').split('\n').map((line, i) => {
        const kind = lineKind(line);
        return kind === 'code' ? (
          <p key={i} dir="ltr" className="font-mono text-[0.9em]">{line}</p>
        ) : (
          <p key={i} dir={kind}>{line || '\u00a0'}</p>
        );
      })}
    </div>
  );
}

// بداية جولة بالمحادثة: خط رفيع ورقمها بالنص
function TurnMarker({ n }: { n: number }) {
  return (
    <li className="flex items-center gap-3 pt-1.5 text-[11px] text-ink-subtle">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <span>
        الجولة <span className="font-display">{n}</span>
      </span>
      <span aria-hidden className="h-px flex-1 bg-line" />
    </li>
  );
}
