import { useEffect, useId, useState } from 'react';
import { tr } from './studio/lang';
import './agentBot.css';

export type BotState = 'idle' | 'thinking' | 'waiting' | 'done' | 'error';

// حالة التنفيذ من السيرفر → حالة الشخصية
export function botStateFromRunStatus(status: string): BotState {
  switch (status) {
    case 'running':
      return 'thinking';
    case 'waiting_approval':
      return 'waiting';
    case 'completed':
      return 'done';
    case 'failed':
      return 'error';
    default:
      return 'idle';
  }
}

const LABELS: Record<BotState, string> = {
  idle: tr('نواة جاهزة', 'Agent ready'),
  thinking: tr('نواة تشتغل', 'Agent working'),
  waiting: tr('نواة تنتظر موافقتك', 'Agent waiting for your approval'),
  done: tr('نواة خلصت', 'Agent finished'),
  error: tr('صار خطأ', 'Something went wrong'),
};

// سرعة دوران الـ Agents حول النواة حسب الحالة (بالثواني)
const ORBIT_SECONDS: Record<BotState, number> = {
  idle: 4,
  thinking: 1.3,
  waiting: 8,
  done: 3,
  error: 0,
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

// مسار المدار (قبل الميلان)
const ORBIT_PATH = 'M10,56 A50,13 0 1,0 110,56 A50,13 0 1,0 10,56';
// مواقع ثابتة للـ Agents إذا الحركة مطفية
const STATIC_SATS = [
  { x: 92, y: 66 },
  { x: 14, y: 52 },
  { x: 70, y: 43.3 },
];

type Props = { state?: BotState; size?: number; className?: string };

export function AgentBot({ state = 'idle', size = 96, className = '' }: Props) {
  // كل نسخة من الشخصية لازم ids خاصة بيها حتى ما تتعارض لو انعرضت أكثر من وحدة
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `${name}-${uid}`;
  const reduced = usePrefersReducedMotion();
  const orbit = ORBIT_SECONDS[state];
  const moving = !reduced && orbit > 0;

  const satellites = (
    <g transform="rotate(-18 60 56)">
      {['sat-blue', 'sat-rose', 'sat'].map((cls, i) =>
        moving ? (
          <circle key={cls} className={cls} r={i === 2 ? 2 : 3}>
            <animateMotion
              dur={`${orbit}s`}
              begin={`${(-orbit * i) / 3}s`}
              repeatCount="indefinite"
              path={ORBIT_PATH}
            />
          </circle>
        ) : (
          <circle key={cls} className={cls} r={i === 2 ? 2 : 3} cx={STATIC_SATS[i].x} cy={STATIC_SATS[i].y} />
        )
      )}
    </g>
  );

  const ring = (cls: string) => (
    <ellipse className={`ring ${cls}`} cx="60" cy="56" rx="50" ry="13" transform="rotate(-18 60 56)" />
  );

  return (
    <svg
      className={`agent-bot agent-bot--${state} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={LABELS[state]}
    >
      <defs>
        <radialGradient id={id('core')} cx="38%" cy="32%" r="75%">
          <stop offset="0%" style={{ stopColor: 'var(--core-1)' }} />
          <stop offset="55%" style={{ stopColor: 'var(--core-2)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--core-3)' }} />
        </radialGradient>
        <radialGradient id={id('halo')}>
          <stop offset="40%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={id('haloMask')}>
          <circle cx="60" cy="56" r="48" fill={`url(#${id('halo')})`} />
        </mask>
        <clipPath id={id('coreClip')}>
          <circle cx="60" cy="56" r="28" />
        </clipPath>
        <clipPath id={id('visorClip')}>
          <rect x="38" y="50" width="44" height="16" rx="8" />
        </clipPath>
        <filter id={id('blur')} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        {/* userSpaceOnUse: الخط المستقيم ارتفاعه صفر، فمنطقة الفلتر النسبية تختفي */}
        <filter id={id('glow')} filterUnits="userSpaceOnUse" x="30" y="40" width="60" height="36">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* النص السفلي من المدار يكون قدام النواة */}
        <mask id={id('front')}>
          <rect x="-40" y="56" width="200" height="90" fill="#fff" transform="rotate(-18 60 56)" />
        </mask>
      </defs>

      <g className="body">
        <circle className="halo" cx="60" cy="56" r="48" mask={`url(#${id('haloMask')})`} />

        <g className="ripples">
          <circle className="ripple" cx="60" cy="56" r="30" />
          <circle className="ripple" cx="60" cy="56" r="30" />
          <circle className="ripple" cx="60" cy="56" r="30" />
        </g>

        {/* خلف النواة */}
        {ring('ring-back')}
        {satellites}

        {/* النواة */}
        <circle cx="60" cy="56" r="28" fill={`url(#${id('core')})`} />
        <g clipPath={`url(#${id('coreClip')})`}>
          <g className="swirl" filter={`url(#${id('blur')})`}>
            <ellipse className="swirl-blob" cx="76" cy="44" rx="14" ry="9" />
            <ellipse className="swirl-blob" cx="44" cy="70" rx="9" ry="6" opacity="0.4" />
          </g>
        </g>
        <ellipse className="gloss" cx="50" cy="40" rx="11" ry="6" transform="rotate(-25 50 40)" />

        {/* الوجه: موجة داخل شريط زجاجي */}
        <rect className="visor" x="38" y="50" width="44" height="16" rx="8" />
        <g filter={`url(#${id('glow')})`} clipPath={`url(#${id('visorClip')})`}>
          <g className="face face-idle">
            <line x1="52" y1="58" x2="68" y2="58" />
          </g>
          <g className="face face-thinking">
            <rect x="46" y="52.5" width="3" height="11" rx="1.5" />
            <rect x="52" y="52.5" width="3" height="11" rx="1.5" />
            <rect x="58.5" y="52.5" width="3" height="11" rx="1.5" />
            <rect x="65" y="52.5" width="3" height="11" rx="1.5" />
            <rect x="71" y="52.5" width="3" height="11" rx="1.5" />
          </g>
          <g className="face face-waiting">
            <path
              className="wave"
              d="M30 58 q2.5 -4 5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0 t5 0"
            />
          </g>
          <g className="face face-done">
            <path d="M51 56 Q60 64 69 56" />
          </g>
          <g className="face face-error">
            <path d="M47 58 L51 55 L55 61 L59 55 L63 61 L67 55 L71 58" />
          </g>
        </g>

        {/* قدام النواة */}
        <g mask={`url(#${id('front')})`}>
          {ring('ring-front')}
          {satellites}
        </g>

        <g className="sparks">
          <path className="spark" d="M98 22 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5z" />
          <path className="spark" d="M20 26 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" />
          <path className="spark" d="M104 78 l1 2.6 2.6 1 -2.6 1 -1 2.6 -1 -2.6 -2.6 -1 2.6 -1z" />
          <path className="spark" d="M16 86 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" />
        </g>
      </g>
    </svg>
  );
}
