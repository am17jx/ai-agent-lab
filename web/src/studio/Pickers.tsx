// اختيارات المحادثة تحت مربع الكتابة: الوضع، والموديل ومستوى التفكير، والأدوات الخارجية، والذاكرة
import { ChevronDown, Map as MapIcon, MessageCircleQuestion, PencilLine, Plug, ShieldAlert, Sparkles, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { urls } from './client';
import { tokens } from './format';
import { tr } from './lang';
import { Dialog, MenuItem, MenuLine, MenuList, MenuTitle, Popover, Segmented, Switch, buttons } from './parts';
import { useQuery } from './query';
import { EFFORTS, MODES, modelName, modelNote, type Engine } from './text';
import type { ChatState, CodexInfo, Effort, Info, Mode, ModelInfo } from './types';

export const useInfo = () => useQuery<Info>(urls.info);
const NO_MODELS: ModelInfo[] = [];

const trigger = 'flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors hover:bg-raised hover:text-ink aria-expanded:bg-raised aria-expanded:text-ink disabled:opacity-40';

// ---- الوضع ----
const MODE_ICONS: Record<Mode, LucideIcon> = { default: MessageCircleQuestion, acceptEdits: PencilLine, plan: MapIcon, auto: Sparkles, bypassPermissions: ShieldAlert };
const MODE_COLOR: Partial<Record<Mode, string>> = { plan: 'text-sky', bypassPermissions: 'text-danger' };
export const CHAT_MODES: Mode[] = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'];
export const TEAM_MODES: Mode[] = ['default', 'acceptEdits', 'auto', 'bypassPermissions'];

export function ModePicker({ value, modes = CHAT_MODES, side = 'top', scope = tr('هاي المحادثة', 'this chat'), onChange }: { value: Mode; modes?: Mode[]; side?: 'top' | 'bottom'; scope?: string; onChange: (mode: Mode) => void }) {
  const [asking, setAsking] = useState(false);
  const Icon = MODE_ICONS[value];
  const pick = (mode: Mode) => (mode === 'bypassPermissions' && value !== mode ? setAsking(true) : onChange(mode));
  return (
    <>
      <Popover
        side={side}
        className="w-[320px]"
        trigger={(props) => (
          <button type="button" {...props} aria-label={tr(`الوضع: ${MODES[value].name}`, `Mode: ${MODES[value].name}`)} className={`${trigger} ${MODE_COLOR[value] ?? 'text-ink-muted'}`}>
            <Icon size={15} /> <span className="@max-sm:sr-only">{MODES[value].name}</span> <ChevronDown size={13} className="opacity-60" />
          </button>
        )}
      >
        {(close) => (
          <MenuList label={tr('الوضع', 'Mode')}>
            {modes.map((mode) => {
              const ModeIcon = MODE_ICONS[mode];
              return <MenuItem key={mode} icon={<ModeIcon size={15} />} checked={mode === value} note={MODES[mode].note} danger={mode === 'bypassPermissions'} onClick={() => { close(); pick(mode); }}>{MODES[mode].name}</MenuItem>;
            })}
          </MenuList>
        )}
      </Popover>
      {asking && (
        <Dialog title={tr('يشتغل بدون أسئلة؟', 'Work without asking?')} onClose={() => setAsking(false)} className="max-w-md">
          <div className="space-y-4 px-6 pb-6 text-sm leading-[1.9] text-ink-muted">
            <p>{tr('الـ Agent يشغّل أي أمر، ويعدّل ويحذف ملفات، حتى برا مجلد المشروع، بدون ما يسألك. إذا غلط، ما كل شي يرجع.', 'The agent runs any command, and edits and deletes files, even outside the project folder, without asking you. If it makes a mistake, not everything can be undone.')}</p>
            <p>{tr('استخدمه بس إذا عندك نسخة محفوظة من شغلك. هذا الاختيار يخص ', 'Use it only if you have a saved copy of your work. This choice applies to ')}{scope}{tr(' بس.', ' only.')}</p>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => { setAsking(false); onChange('bypassPermissions'); }} className={buttons.danger}>{tr('شغّله بدون أسئلة', 'Run without asking')}</button>
              <button type="button" onClick={() => setAsking(false)} className={buttons.ghost}>{tr('رجوع', 'Back')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

// ---- الموديل ومستوى التفكير ----
// ليش Codex مو بالقائمة، وشنو يسوي المستخدم. فارغ: كلشي تمام
export function codexHint(codex?: CodexInfo): string {
  switch (codex?.state) {
    case 'missing': return tr('حتى تستخدم Codex، نصّب Codex CLI على هذا الجهاز وسجّل دخولك بيه.', 'To use Codex, install the Codex CLI on this computer and sign in to it.');
    case 'login': return tr('Codex منصّب بس مو مسجّل دخول. افتح الترمينال واكتب codex login.', "Codex is installed but isn't signed in. Open a terminal and run codex login.");
    case 'error': return tr(`Codex ما اشتغل: ${codex.error}`, `Codex didn't start: ${codex.error}`);
    default: return '';
  }
}

export function ModelPicker({ model, effort, label = tr('الموديل', 'Model'), prefix, side = 'top', engine, onModel, onEffort }: {
  model: string;
  effort?: Effort | null; // undefined: بدون اختيار مستوى
  label?: string;
  prefix?: string; // يبين قبل اسم الموديل
  side?: 'top' | 'bottom';
  engine?: Engine; // الجلسة بدت بهذا المحرك، فما تنتقل لموديل من الثاني
  onModel: (model: string) => void;
  onEffort?: (effort: Effort | null) => void;
}) {
  const info = useInfo();
  const models = info.data?.models ?? NO_MODELS;
  const current = models.find((m) => m.value === model);
  const [older, setOlder] = useState(false);
  const open = models.filter((m) => !engine || (m.engine ?? 'claude') === engine);
  const shown = open.filter((m) => !m.older || older || m.value === model);
  const hidden = open.length - shown.length;
  const codex = shown.filter((m) => m.engine === 'codex');
  const hint = engine ? '' : codexHint(info.data?.codex);
  const item = (m: ModelInfo, close: () => void) => (
    <MenuItem key={m.value} checked={m.value === model} note={m.value === 'default' ? <>{tr('هسه ', 'Currently ')}<bdi dir="ltr">{modelName('default', models)}</bdi>{tr('، ويتحدث لوحده', ', and it updates by itself')}</> : modelNote(m)} onClick={() => { close(); onModel(m.value); }}>
      {m.value === 'default' ? tr('اللي ينصح بيه Claude', 'What Claude recommends') : <bdi dir="ltr">{m.name}</bdi>}
    </MenuItem>
  );
  return (
    <Popover
      side={side}
      className="w-[330px]"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`${label}: ${modelName(model, models)}`} className={`${trigger} text-ink-muted`}>
          {prefix && <span className="text-ink-subtle">{prefix}</span>}
          <bdi dir="ltr">{modelName(model, models)}</bdi>
          {effort && <span className="text-ink-subtle">· {EFFORTS[effort]}</span>}
          <ChevronDown size={13} className="opacity-60" />
        </button>
      )}
    >
      {(close) => (
        <MenuList label={label}>
          <MenuTitle>{label}</MenuTitle>
          {info.error && !models.length && <p className="px-2.5 py-2 text-[13px] text-danger">{info.error.message}</p>}
          {info.loading && !models.length && <p className="px-2.5 py-2 text-[13px] text-ink-subtle">{tr('يجيب الموديلات المتاحة لحسابك…', 'Getting the models available to your account…')}</p>}
          {shown.map((m) => m.engine !== 'codex' && item(m, close))}
          {hidden > 0 && <MenuItem onClick={() => setOlder(true)}><span className="text-ink-subtle">{tr('موديلات أقدم (', 'Older models (')}{hidden})</span></MenuItem>}
          {codex.length > 0 && <>{engine !== 'codex' && <MenuLine />}<MenuTitle>Codex</MenuTitle>{codex.map((m) => item(m, close))}</>}
          {hint && <><MenuLine /><p dir="auto" className="px-2.5 py-1.5 text-xs leading-relaxed text-ink-subtle wrap-anywhere">{hint}</p></>}
          {engine && <p className="px-2.5 py-1.5 text-xs leading-relaxed text-ink-subtle">{tr(`بدت وية ${engine === 'codex' ? 'Codex' : 'Claude'}، فتبقى وياه. للثاني ابدي وحدة جديدة.`, `This started with ${engine === 'codex' ? 'Codex' : 'Claude'} and stays with it. Start a new one to use the other.`)}</p>}
          {onEffort && effort !== undefined && current && current.efforts.length > 0 && (
            <>
              <MenuLine />
              <MenuTitle>{tr('مستوى التفكير', 'Thinking level')}</MenuTitle>
              <Segmented
                label={tr('مستوى التفكير', 'Thinking level')}
                className="mx-1 mb-1"
                value={effort ?? 'auto'}
                options={[{ value: 'auto', label: tr('تلقائي', 'Automatic') }, ...current.efforts.map((e) => ({ value: e, label: e === 'xhigh' ? tr('عالي+', 'High+') : EFFORTS[e], title: EFFORTS[e] }))]}
                onChange={(e) => onEffort(e === 'auto' ? null : (e as Effort))}
              />
              <p className="px-2.5 pb-1.5 text-xs leading-relaxed text-ink-subtle">{tr('الأعلى أدق بالشغل الصعب، وأبطأ، ويصرف أكثر.', 'Higher is more accurate on hard work, slower, and uses more.')}</p>
            </>
          )}
        </MenuList>
      )}
    </Popover>
  );
}

// ---- الأدوات الخارجية ----
const SERVER_STATE: Record<string, { text: string; className: string }> = {
  connected: { text: tr('متصل', 'Connected'), className: 'text-sky' },
  pending: { text: tr('يتصل', 'Connecting'), className: 'text-ink-subtle' },
  'needs-auth': { text: tr('يحتاج تسجيل دخول', 'Needs sign-in'), className: 'text-amber' },
  failed: { text: tr('ما اتصل', "Didn't connect"), className: 'text-danger' },
  disabled: { text: tr('مطفي', 'Off'), className: 'text-ink-subtle' },
};
// المتصلة أول، بنفس ترتيب القائمة فوق
const serverRank = (status: string) => (Object.keys(SERVER_STATE).indexOf(status) + 1) || 9;

export function ConnectorsMenu({ on, servers, onChange }: { on: boolean; servers: ChatState['servers']; onChange: (on: boolean) => void }) {
  return (
    <Popover
      side="top"
      className="w-[320px]"
      trigger={(props) => (
        <button type="button" {...props} aria-label={tr('الأدوات الخارجية', 'External tools')} title={tr('الأدوات الخارجية (MCP)', 'External tools (MCP)')} className={`${trigger} ${on ? 'text-ink-muted' : 'text-ink-subtle/60'}`}>
          <Plug size={15} />
        </button>
      )}
    >
      {() => (
        <div className="p-1.5">
          <Switch checked={on} onChange={onChange} note={tr('الأدوات المربوطة بحسابك وبهذا المشروع (MCP). بدونها المحادثة تبدي أسرع، وتبقى ذاكرة أكثر للشغل.', 'The tools connected to your account and to this project (MCP). Without them a chat starts faster and has more memory left for the work.')}>{tr('أدواتك الخارجية', 'Your external tools')}</Switch>
          {on && servers && servers.length > 0 && (
            <ul className="mt-1 max-h-60 overflow-y-auto border-t border-line px-2.5 py-2 text-[13px]">
              {[...servers].sort((a, b) => serverRank(a.status) - serverRank(b.status) || a.name.localeCompare(b.name)).map((s) => {
                const state = SERVER_STATE[s.status] ?? { text: s.status, className: 'text-ink-subtle' };
                return <li key={s.name} className="flex items-baseline justify-between gap-3 py-1"><bdi dir="ltr" className="truncate text-ink-muted">{s.name}</bdi><span className={`shrink-0 text-xs ${state.className}`}>{state.text}</span></li>;
              })}
            </ul>
          )}
          {on && !servers && <p className="px-2.5 pb-2 text-xs text-ink-subtle">{tr('القائمة تبين أول ما تبدي تكتب.', 'The list appears once you start writing.')}</p>}
        </div>
      )}
    </Popover>
  );
}

// ---- الذاكرة المستخدمة ----
const PARTS: Record<string, string> = {
  messages: tr('المحادثة', 'Chat'), system_prompt: tr('تعليمات Claude', "Claude's instructions"), system_tools: tr('أدواته', 'Its tools'), mcp_tools: tr('الأدوات الخارجية', 'External tools'), mcp_instructions: tr('تعليمات الأدوات الخارجية', 'External tool instructions'),
  custom_agents: tr('الـ agents الفرعية', 'Subagents'), memory_files: tr('ملفات CLAUDE.md', 'CLAUDE.md files'), skills: tr('المهارات', 'Skills'),
};
const ringColor = (percent: number) => (percent >= 90 ? 'var(--color-danger)' : percent >= 70 ? 'var(--color-amber)' : 'var(--color-sky)');

export function ContextMeter({ context, onCompact, busy }: { context: ChatState['context']; onCompact?: () => void; busy: boolean }) {
  if (!context) return null;
  const percent = Math.min(100, Math.round(context.percent));
  const largest = Math.max(...context.parts.map((p) => p.tokens), 1);
  return (
    <Popover
      side="top"
      align="end"
      className="w-[300px]"
      trigger={(props) => (
        <button type="button" {...props} aria-label={tr(`الذاكرة المستخدمة ${percent}%`, `Memory used ${percent}%`)} title={tr(`الذاكرة المستخدمة ${percent}%`, `Memory used ${percent}%`)} className={`${trigger} text-ink-subtle`}>
          <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden className="-rotate-90">
            <circle cx="10" cy="10" r="7.5" fill="none" stroke="var(--color-line-bold)" strokeWidth="2.6" />
            <circle cx="10" cy="10" r="7.5" fill="none" stroke={ringColor(percent)} strokeWidth="2.6" strokeLinecap="round" pathLength="100" strokeDasharray={`${Math.max(percent, 1)} 100`} />
          </svg>
          <span dir="ltr" className="text-xs tabular-nums @max-sm:sr-only">{percent}%</span>
        </button>
      )}
    >
      {(close) => (
        <div className="space-y-3 p-4">
          <div>
            <p className="text-[13px] text-ink">{tr('ذاكرة المحادثة', 'Chat memory')}</p>
            <p className="mt-0.5 text-xs text-ink-subtle">{tr('مستخدم ', 'Using ')}<bdi dir="ltr">{tokens(context.used)} / {tokens(context.max)}</bdi>{tr(' توكن. لما تمتلي، القديم يتلخّص والشغل يكمل.', ' tokens. When it fills up, the older part is summarized and the work continues.')}</p>
          </div>
          <ul className="space-y-1.5">
            {[...context.parts].sort((a, b) => b.tokens - a.tokens).map((p) => (
              <li key={p.name} className="text-xs">
                <span className="flex justify-between gap-3 text-ink-muted"><bdi>{PARTS[p.id ?? ''] ?? p.name}</bdi><bdi dir="ltr" className="tabular-nums text-ink-subtle">{tokens(p.tokens)}</bdi></span>
                <span aria-hidden className="mt-1 block h-[3px] rounded-full bg-line"><span className="block h-full rounded-full bg-cerulean" style={{ width: `${Math.max(1.5, (p.tokens / largest) * 100)}%` }} /></span>
              </li>
            ))}
          </ul>
          {onCompact && <button type="button" disabled={busy} onClick={() => { close(); onCompact(); }} className={`${buttons.outline} w-full`}>{tr('لخّص القديم هسه', 'Summarize the older part now')}</button>}
        </div>
      )}
    </Popover>
  );
}
