// الشريط فوق المحادثة أو الفريق: العنوان، وأزرار القائمة الجانبية واللوحة
import { GitCompareArrows, PanelLeft, PanelRight, Pencil } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dirOf } from './direction';
import { DIR, tr } from './lang';
import { useLayout } from './layout';
import { IconButton, Nucleus } from './parts';

// القائمة بأول السطر واللوحة بآخره، والأيقونة ترسم نفس الجهة
const [StartPanel, EndPanel] = DIR === 'rtl' ? [PanelRight, PanelLeft] : [PanelLeft, PanelRight];

export function TopBar({ icon, title, section = false, onRename, children }: {
  icon?: ReactNode;
  section?: boolean; // عنوان قسم بالمشروع، مو عنوان محادثة: أكبر وبالكوفي
  title: ReactNode; // نص، أو مسار تنقل
  onRename?: { value: string; save: (title: string) => void };
  children?: ReactNode; // أزرار إضافية
}) {
  const { sidebar, toggleSidebar, panel, togglePanel, changes } = useLayout();
  const [editing, setEditing] = useState(false);
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
      <IconButton label={sidebar ? tr('اخفي القائمة', 'Hide the menu') : tr('اعرض القائمة', 'Show the menu')} active={false} onClick={toggleSidebar}><StartPanel size={17} /></IconButton>
      {icon && <span className="ms-1 flex shrink-0">{icon}</span>}
      {editing && onRename ? (
        <TitleField value={onRename.value} onDone={(next) => { setEditing(false); if (next && next !== onRename.value) onRename.save(next); }} />
      ) : (
        <div className="group/title flex min-w-0 flex-1 items-center gap-1">
          <h1 className={`min-w-0 truncate ${section ? 'font-kufi text-[21px] font-medium leading-8 text-white' : 'text-[14px] font-medium text-ink'}`}>{title}</h1>
          {onRename && <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover/title:opacity-100 pointer-coarse:opacity-100"><IconButton small label={tr('غيّر العنوان', 'Rename')} onClick={() => setEditing(true)}><Pencil size={13} /></IconButton></span>}
        </div>
      )}
      {children}
      <button
        type="button"
        onClick={togglePanel}
        aria-pressed={panel}
        aria-label={panel ? tr('سد لوحة الملفات', 'Close the files panel') : tr('افتح لوحة الملفات والتغييرات', 'Open the files and changes panel')}
        title={tr('التغييرات والملفات', 'Changes and files')}
        className={`flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors ${panel ? 'bg-cerulean/20 text-sky-light' : 'text-ink-subtle hover:bg-raised hover:text-ink'}`}
      >
        {changes ? <><GitCompareArrows size={15} /><span className="tabular-nums">{changes}</span></> : <EndPanel size={17} />}
      </button>
    </header>
  );
}

// الحالة بعدها ما وصلت من السيرفر، أو ما انفتحت
export function Opening({ title = '', error, children }: { title?: string; error?: string; children?: ReactNode }) {
  return (
    <>
      <TopBar title={title} />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center text-sm text-ink-subtle">
        {error ? <><p role="alert" className="max-w-md leading-relaxed">{error}</p>{children}</> : <Nucleus state="running" size={34} />}
      </div>
    </>
  );
}

function TitleField({ value, onDone }: { value: string; onDone: (value: string) => void }) {
  const [text, setText] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current!.select(), []);
  return (
    <input
      ref={field}
      dir={dirOf(text)}
      aria-label={tr('عنوان المحادثة', 'Chat title')}
      value={text}
      maxLength={120}
      autoFocus
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onDone(text.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) onDone(text.trim());
        if (e.key === 'Escape') onDone(value);
      }}
      className="min-w-0 flex-1 rounded-lg border border-cerulean bg-jet px-2.5 py-1 text-[14px] outline-none"
    />
  );
}
