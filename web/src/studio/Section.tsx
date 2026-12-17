// هيكل أي قسم من أقسام المشروع: الشريط فوق، والمحتوى بالوسط، وشريط ثابت تحت إذا أكو شي محدد
import { type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Forward } from './Forward';
import { Nucleus } from './parts';
import { TopBar } from './TopBar';

export function SectionPage({ icon: Icon, title, note, actions, footer, children }: {
  icon: LucideIcon;
  title: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <TopBar section icon={<Icon size={18} className="text-sky" />} title={title} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[980px] animate-screen space-y-7 px-5 pb-14 pt-6">
          {(note || actions) && (
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <p className="max-w-[560px] text-[13.5px] leading-[1.9] text-ink-subtle">{note}</p>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
          )}
          {children}
        </div>
      </div>
      {footer}
    </>
  );
}

// «القسم ‹ العنصر» بالشريط فوق
export const Crumb = ({ href, parent, children }: { href: string; parent: string; children: ReactNode }) => (
  <span className="flex min-w-0 items-center gap-1.5 font-sans text-[15px]">
    <a href={href} className="shrink-0 text-ink-subtle hover:text-ink">{parent}</a>
    <Forward size={14} aria-hidden className="shrink-0 text-ink-subtle" />
    <bdi className="truncate">{children}</bdi>
  </span>
);

export const Heading = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-2.5 flex items-center justify-between gap-3">
    <h2 className="text-[15.5px] font-semibold leading-7 text-white">{children}</h2>
    {aside}
  </div>
);

export const Waiting = () => <div className="flex justify-center py-14"><Nucleus state="running" size={30} /></div>;
export const Problem = ({ error }: { error: Error }) => <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error.message}</p>;

export function Blank({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[18px] border border-dashed border-line-strong px-6 py-12 text-center">
      <Icon size={28} strokeWidth={1.4} className="text-ink-subtle" />
      <p className="mt-1 text-[15px] font-medium">{title}</p>
      {children && <div className="max-w-md text-[13px] leading-[1.9] text-ink-subtle">{children}</div>}
    </div>
  );
}
