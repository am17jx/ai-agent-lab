// الفريق بنظرة وحدة: القائد بالنص والأعضاء يدورون حواليه، وكل رسالة أو مهمة تبين وهي تنتقل بينهم
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { AgentBot, type BotState } from '../AgentBot';
import { Astrolabe } from './Astrolabe';
import { dirOf } from './direction';
import { tr } from './lang';
import { Nucleus, type Glow } from './parts';
import { LEAD_NAME } from './text';
import type { TeamLog } from './types';

type Spot = readonly [x: number, y: number]; // نسبة من عرض وطول المساحة

const LEAD_SPOT: Spot = [50, 45];
const USER_SPOT: Spot = [50, 110]; // المستخدم تحت، يم مربع الكتابة
// أماكن الأعضاء حسب عددهم. اليمين أول، باتجاه القراءة
const SPOTS: Spot[][] = [
  [],
  [[83, 46]],
  [[84, 46], [16, 46]],
  [[84, 25], [84, 71], [16, 46]],
  [[84, 25], [84, 71], [16, 25], [16, 71]],
  [[84, 16], [84, 49], [84, 82], [16, 29], [16, 67]],
];

const bend = ([ax, ay]: Spot, [bx, by]: Spot): Spot => [ax + (bx - ax) * 0.5, by + (ay - by) * 0.06];
const curve = (a: Spot, b: Spot) => `M${a.join(' ')}Q${bend(a, b).join(' ')} ${b.join(' ')}`;
function along(a: Spot, c: Spot, b: Spot, t: number): Spot {
  const at = (i: 0 | 1) => (1 - t) ** 2 * a[i] + 2 * (1 - t) * t * c[i] + t ** 2 * b[i];
  return [at(0), at(1)];
}

export interface Satellite {
  name: string;
  note: string; // شنو يسوي هسه، أو دوره
  glow: Glow;
  href?: string;
  spent?: string; // شكد صرف توكن
  ghost?: boolean; // مكان لعضو بعده ما انضم
  codex?: boolean; // يشتغل بـ Codex
}

// ---- الإشارات ----
const FRAMES = 14;
const MAX_AT_ONCE = 5;

function fly(layer: HTMLElement, a: Spot, b: Spot, delay: number) {
  // الخط مرسوم من القائد للعضو، فالإشارة تمشي عليه نفسه بالاتجاهين. بين عضوين تمر قريب من القائد
  const c = a === LEAD_SPOT ? bend(a, b) : b === LEAD_SPOT ? bend(b, a) : LEAD_SPOT;
  const dot = document.createElement('span');
  dot.className = 'signal';
  layer.append(dot);
  const frames = Array.from({ length: FRAMES + 1 }, (_, i) => {
    const t = i / FRAMES;
    const [x, y] = along(a, c, b, t);
    return { left: `${x}%`, top: `${y}%`, opacity: t < 0.12 || t > 0.9 ? 0 : 1 };
  });
  const remove = () => dot.remove();
  dot.animate(frames, { duration: 950, delay, easing: 'cubic-bezier(0.45, 0, 0.35, 1)' }).finished.then(remove, remove);
}

// حدث بالسجل ← منين ولوين. المهمة تطلع من القائد، ونتيجتها ترجعله
function trips(entry: TeamLog, members: Satellite[], spotOf: (name: string) => Spot | undefined): [Spot, Spot][] {
  const { kind, from = '', to = '', status } = entry;
  const trip = (a: string, b: string): [Spot, Spot][] => {
    const [x, y] = [spotOf(a), spotOf(b)];
    return x && y && x !== y ? [[x, y]] : [];
  };
  if (kind === 'message') return to === 'all' ? ['lead', ...members.map((m) => m.name)].flatMap((n) => (n === from ? [] : trip(from, n))) : trip(from, to);
  if (kind === 'task' && status === 'pending') return trip('lead', from);
  if (kind === 'task' && (status === 'completed' || status === 'blocked')) return trip(from, 'lead');
  return [];
}

function Signals({ log, members }: { log: TeamLog[]; members: Satellite[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null); // آخر حدث انعرض. null: أول مرة، والقديم ما ينعاد
  useEffect(() => {
    const before = last.current;
    last.current = log.at(-1)?.id ?? '';
    const el = layer.current!;
    if (before === null || before === last.current || !el.offsetParent || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const spots = SPOTS[members.length] ?? [];
    const spotOf = (name: string) => (name === 'lead' ? LEAD_SPOT : name === 'user' ? USER_SPOT : spots[members.findIndex((m) => m.name === name)]);
    const fresh = log.slice(log.findIndex((e) => e.id === before) + 1);
    fresh.flatMap((e) => trips(e, members, spotOf)).slice(-MAX_AT_ONCE).forEach(([a, b], i) => fly(el, a, b, i * 160));
  }, [log, members]);
  return <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden text-sky" />;
}

// ---- العضو ----
const EDGE: Record<Glow, string> = {
  idle: 'border-line-strong', running: 'border-sky-deep', waiting: 'border-neon-rose/60', done: 'border-sky-deep', error: 'border-danger/50',
};

function Card({ member, className = '', style }: { member: Satellite; className?: string; style?: CSSProperties }) {
  const { name, note, glow, href, ghost, spent, codex } = member;
  const inner = (
    <>
      <span className="flex items-center gap-2">
        <Nucleus state={glow} size={17} />
        <bdi className="min-w-0 truncate text-[13.5px] font-medium text-ink">{name}</bdi>
        {codex && name !== 'Codex' && <bdi dir="ltr" className="shrink-0 rounded-full border border-line-strong px-1.5 text-[10px] leading-4 text-ink-muted">Codex</bdi>}
        {spent && <bdi dir="ltr" title={tr(`صرف ${spent} توكن`, `Used ${spent} tokens`)} className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{spent}</bdi>}
      </span>
      <span dir={dirOf(note)} title={note} className={`mt-0.5 block truncate text-page text-xs ${glow === 'waiting' ? 'text-rose-light' : glow === 'error' ? 'text-danger' : 'text-ink-subtle'}`}>{note}</span>
    </>
  );
  const shape = `block rounded-2xl border px-3 py-2 ${ghost ? 'border-dashed border-line-bold bg-jet/60' : `${EDGE[glow]} bg-card/95 shadow-lg`} ${className}`;
  return href ? <a href={href} style={style} className={`${shape} transition-colors hover:border-sky hover:bg-raised`}>{inner}</a> : <div style={style} className={shape}>{inner}</div>;
}

const NO_LOG: TeamLog[] = [];

export function Orbit({ lead, members, log = NO_LOG, height = 300 }: {
  lead: { state: BotState; note: ReactNode; href?: string; spent?: string };
  members: Satellite[];
  log?: TeamLog[];
  height?: number;
}) {
  const spots = SPOTS[members.length] ?? [];
  const bot = (
    <>
      <AgentBot state={lead.state} size={128} className="-mb-3" />
      <span className="text-[15.5px] font-semibold text-white">{LEAD_NAME}</span>
      <span className="mt-0.5 block max-w-[230px] truncate text-xs text-ink-subtle">{lead.note}{lead.spent && <> · <bdi dir="ltr" title={tr(`صرف ${lead.spent} توكن`, `Used ${lead.spent} tokens`)} className="text-[11px] tabular-nums">{lead.spent}</bdi></>}</span>
    </>
  );
  const center = 'flex flex-col items-center rounded-3xl px-3 pb-1 text-center';
  return (
    <div className="@container">
      <div className="relative hidden @[600px]:block" style={{ height }}>
        <Astrolabe className="absolute left-1/2 top-[45%] h-[118%] -translate-x-1/2 -translate-y-1/2 [mask-image:radial-gradient(closest-side,#000_55%,transparent)]" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
          {members.map((m, i) => spots[i] && <path key={m.name} d={curve(LEAD_SPOT, spots[i])} vectorEffect="non-scaling-stroke" className={`orbit-line ${m.glow === 'running' ? 'active' : ''}`} />)}
        </svg>
        <Signals log={log} members={members} />
        <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${LEAD_SPOT[0]}%`, top: `${LEAD_SPOT[1]}%` }}>
          {lead.href ? <a href={lead.href} title={tr('افتح محادثة القائد', "Open the lead's chat")} className={`${center} transition-colors hover:bg-raised/60`}>{bot}</a> : <div className={center}>{bot}</div>}
        </div>
        {members.map((m, i) => spots[i] && (
          <Card key={m.name} member={m} className="satellite absolute w-[clamp(150px,29%,214px)]" style={{ left: `${spots[i][0]}%`, top: `${spots[i][1]}%`, animationDelay: `${i * 70}ms` }} />
        ))}
      </div>

      {/* مكان ضيق: نفس الناس بقائمة. الأماكن الفارغة ما بيها كلام يستاهل سطر كامل */}
      <ul className={`grid gap-2 @[600px]:hidden ${members.every((m) => m.ghost) ? 'grid-cols-2' : '@[400px]:grid-cols-2'}`}>
        <li className="col-span-full"><Card member={{ name: LEAD_NAME, note: typeof lead.note === 'string' ? lead.note : '', glow: LEAD_GLOW[lead.state], href: lead.href, spent: lead.spent }} /></li>
        {members.map((m) => <li key={m.name}><Card member={m} /></li>)}
      </ul>
    </div>
  );
}

const LEAD_GLOW: Record<BotState, Glow> = { idle: 'idle', thinking: 'running', waiting: 'waiting', done: 'done', error: 'error' };
