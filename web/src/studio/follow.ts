// يلحق آخر الكلام وهو ينكتب، إلا إذا المستخدم صعد يقرا أو فتح تفاصيل شي
import { useEffect, useRef, useState } from 'react';

const NEAR = 48; // قريب من الأخير: نبقى نلحق الجديد
const FAR = 320;
const SETTLE = 1500; // أول ما تنفتح: الخطوط والكود يغيّرون الطول لحظة

// gap: قد باقي تحت. moved: قد تحركت الصفحة من آخر مرة.
// بس الصعود يوقف المتابعة. إذا بعدنا عن الأخير بدون صعود، فالكلام كبر أو المساحة صغرت قبل ما يوصل حدث التمرير
export function follows(now: boolean, gap: number, moved: number): boolean {
  if (gap < NEAR) return true;
  return moved < 0 ? false : now;
}

// following: شي جديد ممكن يوصل هسه. وهي واقفة، فتح التفاصيل ما يحرك الصفحة
// fromTop: بداية جلسة بدون كلام، تنفتح من فوق
export function useFollow(following: boolean, fromTop = false) {
  const opensAtTop = useRef(fromTop);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const active = useRef(following);
  const until = useRef(0);
  active.current = following;
  const [away, setAway] = useState(false);

  useEffect(() => {
    const el = scroller.current!;
    const inner = content.current!;
    if (!opensAtTop.current) until.current = Date.now() + SETTLE;
    let top = el.scrollTop;
    const toEnd = () => {
      el.scrollTop = el.scrollHeight;
      top = el.scrollTop;
    };
    const observer = new ResizeObserver(() => {
      if (stick.current && (active.current || Date.now() < until.current)) toEnd();
      setAway(el.scrollHeight - el.scrollTop - el.clientHeight > FAR);
    });
    const onScroll = () => {
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      stick.current = follows(stick.current, gap, el.scrollTop - top);
      top = el.scrollTop;
      setAway(gap > FAR);
    };
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element).closest('button, summary')) stick.current = false;
    };
    observer.observe(el);
    observer.observe(inner);
    el.addEventListener('scroll', onScroll, { passive: true });
    inner.addEventListener('click', onClick, true);
    if (!opensAtTop.current) toEnd();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', onScroll);
      inner.removeEventListener('click', onClick, true);
    };
  }, []);

  const goEnd = () => {
    stick.current = true;
    until.current = Date.now() + SETTLE;
    scroller.current!.scrollTop = scroller.current!.scrollHeight;
  };
  return { scroller, content, away, goEnd };
}
