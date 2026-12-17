// شعار المنصة: النواة بدون حركة
import { useId } from 'react';
import { tr } from './lang';

export function LogoMark({ size = 34 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden className="shrink-0">
      <defs>
        <radialGradient id={id} cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#7FD4F2" />
          <stop offset="55%" stopColor="#0E86B3" />
          <stop offset="100%" stopColor="#06283A" />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="56" rx="50" ry="13" transform="rotate(-18 60 56)" fill="none" stroke="#52C0E6" strokeWidth="3" strokeDasharray="10 6" />
      <circle cx="60" cy="56" r="28" fill={`url(#${id})`} />
      <rect x="38" y="50" width="44" height="16" rx="8" fill="#070D14" opacity=".85" />
      <line x1="52" y1="58" x2="68" y2="58" stroke="#95DFF7" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div>
        <p dir="ltr" className="text-page font-display text-[15px] font-semibold tracking-[.06em]">
          AGENT <span className="text-neon-rose">LAB</span>
        </p>
        <p className="text-xs text-ink-subtle">{tr('فريقك على مشاريعك', 'Your team, on your projects')}</p>
      </div>
    </div>
  );
}
