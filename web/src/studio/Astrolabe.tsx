// نقش الأسطرلاب: حافة مدرّجة بالدرجات، وخطوط ارتفاع السماء، ودائرة البروج. زينة بس، والألوان من studio.css
import { useId } from 'react';

const HEIGHTS = [0, 1, 2, 3, 4, 5, 6]; // خطوط الارتفاع: كل دائرة أصغر وأعلى من اللي قبلها
const SIDES = [70, 130, 240]; // خطوط السمت: أقواس تلتقي عند سمت الراس

export function Astrolabe({ className = '' }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 400 400" aria-hidden className={`astrolabe pointer-events-none ${className}`}>
      <defs><clipPath id={id}><circle cx="200" cy="200" r="172" /></clipPath></defs>
      <circle cx="200" cy="200" r="196" />
      <circle cx="200" cy="200" r="178" />
      <circle cx="200" cy="200" r="172" className="faint" />
      <circle cx="200" cy="200" r="187" pathLength="360" className="ticks" />
      <circle cx="200" cy="200" r="184" pathLength="360" className="ticks long" />
      <g clipPath={`url(#${id})`} className="faint">
        {HEIGHTS.map((i) => <circle key={i} cx="200" cy={208 - i * 15} r={150 - i * 23} />)}
        {SIDES.map((d) => [-1, 1].map((side) => <circle key={d * side} cx={200 + d * side} cy="262" r={Math.hypot(d, 162)} />))}
        <path d="M28 200H372M200 28V372" />
      </g>
      <circle cx="200" cy="222" r="112" className="zodiac" />
    </svg>
  );
}
