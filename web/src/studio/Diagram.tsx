// مخطط Mermaid داخل كلام الـ Agent أو تقرير. المكتبة تنزل وية أول مخطط بس، ومحفوظة بالمشروع فما تحتاج إنترنت.
// ألوانه متغيرات CSS (studio.css)، فنفس الرسم يصير فاتح لما ينطبع. إذا كتابته غلط يبقى الكود بمكانه
import { Code, Maximize2, Workflow, Wrench } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { orderText } from './diagramText';
import { tr } from './lang';
import { Dialog, IconButton } from './parts';

const SETTLE = 150; // الكود بعده ينكتب: ننتظر يهدأ
const DOUBT = 1200; // الغلط ممكن بس لأنه ناقص، فما نكول عنه غلط رأسًا
const FONT = '"IBM Plex Sans Arabic", sans-serif';

// صفحة تعرف شلون تطلب تصليح مخطط ما انرسم (مثل صفحة التقرير)
export const RepairContext = createContext<((code: string, error: string) => void) | null>(null);

let library: Promise<typeof import('mermaid').default> | undefined;
async function load() {
  library ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables: { fontFamily: FONT, fontSize: '14px' } });
    return mermaid;
  }).catch((err) => {
    library = undefined; // النت أو السيرفر طاح: المرة الجاية نجرب من جديد
    throw err;
  });
  // قياس النص لازم يصير بالخط الحقيقي، وإلا الكلام يطلع من المربع
  await Promise.allSettled([document.fonts.load(`14px ${FONT}`, 'عa')]);
  return library;
}

interface Drawing {
  svg: string;
  width: number;
}

export function Diagram({ code, source }: { code: string; source: ReactNode }) {
  const id = `diagram${useId().replace(/\W/g, '')}`;
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [error, setError] = useState('');
  const [raw, setRaw] = useState(false);
  const [large, setLarge] = useState(false);
  const repair = useContext(RepairContext);

  useEffect(() => {
    let live = true;
    let timer = setTimeout(async () => {
      try {
        const { svg, width } = await (await load()).render(id, code);
        if (!live) return;
        setDrawing({ svg: orderText(svg), width });
        setError('');
      } catch (err) {
        if (!live) return;
        timer = setTimeout(() => {
          setDrawing(null);
          setError(err instanceof Error ? err.message : String(err));
        }, DOUBT);
      }
    }, SETTLE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, code]);

  if (!drawing) {
    return (
      <div className="space-y-2">
        {source}
        {error && (
          <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-amber print:hidden">
            <span title={error}>{tr('هذا المخطط ما انرسم، فيبين كوده.', "This diagram couldn't be drawn, so its code is shown.")}</span>
            {repair && <button type="button" onClick={() => repair(code, error)} className="inline-flex items-center gap-1.5 text-sky hover:text-sky-light"><Wrench size={13} />{tr(' اطلب تصليحه', ' Ask for a fix')}</button>}
          </p>
        )}
      </div>
    );
  }
  return (
    <figure aria-label={tr('مخطط', 'Diagram')} className="diagram overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex h-9 items-center gap-1 border-b border-line pe-1.5 ps-3.5 text-xs text-ink-subtle print:hidden">
        <Workflow size={14} aria-hidden /> <span className="me-auto ps-1">{tr('مخطط', 'Diagram')}</span>
        <IconButton small label={raw ? tr('اعرض الرسم', 'Show drawing') : tr('اعرض الكود', 'Show code')} active={raw} onClick={() => setRaw(!raw)}><Code size={14} /></IconButton>
        <IconButton small label={tr('كبّر المخطط', 'Enlarge diagram')} onClick={() => setLarge(true)}><Maximize2 size={14} /></IconButton>
      </div>
      {raw && <div className="p-3 print:hidden">{source}</div>}
      <Svg drawing={drawing} className={`p-4 ${raw ? 'hidden print:block' : ''}`} />
      {large && (
        <Dialog title={tr('مخطط', 'Diagram')} onClose={() => setLarge(false)} className="!max-h-[94dvh] max-w-[min(1500px,96vw)]">
          {/* بحجمه الطبيعي أو أكبر، ويتمرر إذا أوسع من الشاشة. رقم ثاني: نفس الرسم موجود بالصفحة */}
          <div className="diagram min-h-0 flex-1 overflow-auto border-t border-line bg-panel p-6">
            <div className="mx-auto" style={{ width: Math.max(drawing.width * 1.25, 600) }}>
              <Svg drawing={{ ...drawing, svg: drawing.svg.replaceAll(id, `${id}L`).replace(/max-width:[\d.]+px;?/, '') }} />
            </div>
          </div>
        </Dialog>
      )}
    </figure>
  );
}

// الناتج من Mermaid بدون سكربتات ولا HTML خام (strict)، والنص داخله مهرّب. dir: مكان النص ينحسب من اليسار
const Svg = ({ drawing, className = '' }: { drawing: Drawing; className?: string }) => (
  <div dir="ltr" className={`flex justify-center ${className}`} dangerouslySetInnerHTML={{ __html: drawing.svg }} />
);
