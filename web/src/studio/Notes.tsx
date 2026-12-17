// ملاحظات المراجعة: على سطر أو على ملف. تنحفظ بالمتصفح لحد ما ترجع للـ Agent
import { MessageSquarePlus, MessageSquareText, Pencil, Trash2 } from 'lucide-react';
import { createContext, useContext, useMemo, useState } from 'react';
import { pointKey, type DiffPoint } from './Code';
import { dirOf } from './direction';
import { tr } from './lang';
import { IconButton, buttons, textInput } from './parts';
import { useStored } from './storage';
import type { ReviewNote } from './types';

type Draft = Omit<ReviewNote, 'id'> & { id?: string };

export interface Notes {
  list: ReviewNote[];
  draft: Draft | null; // ملاحظة وحدة تنكتب بالوقت الواحد
  begin: (draft: Draft | null) => void;
  save: (text: string) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export const NotesContext = createContext<Notes | null>(null);

const NONE: ReviewNote[] = [];

export function useNotes(copy: string): Notes {
  const [list, setList] = useStored<ReviewNote[]>(`notes:${copy}`, NONE);
  const [draft, setDraft] = useState<Draft | null>(null);
  return useMemo(() => ({
    list,
    draft,
    begin: setDraft,
    save(text) {
      if (!draft) return;
      const note = { ...draft, text, id: draft.id ?? crypto.randomUUID() };
      setList(draft.id ? list.map((n) => (n.id === draft.id ? note : n)) : [...list, note]);
      setDraft(null);
    },
    remove: (id) => setList(list.filter((n) => n.id !== id)),
    clear() {
      setList(NONE);
      setDraft(null);
    },
  }), [list, draft, setList]);
}

// الفرق بصفحة المراجعة: الأسطر تنضغط، والمحرر يبين تحت السطر. بباقي الشاشات ما يتغير شي
export function useDiffNotes(path: string) {
  const notes = useContext(NotesContext);
  return useMemo(() => {
    if (!notes) return {};
    const { draft } = notes;
    const here = draft?.path === path && draft.line !== null && !draft.id;
    return {
      onLine: ({ line, removed, code }: DiffPoint) => notes.begin({ path, line, removed, code, text: '' }),
      marked: new Set(notes.list.filter((n) => n.path === path && n.line !== null).map(pointKey)),
      editor: here ? { at: pointKey(draft), node: <NoteEditor key={`${path}:${pointKey(draft)}`} notes={notes} /> } : null,
    };
  }, [notes, path]);
}

function NoteEditor({ notes }: { notes: Notes }) {
  const draft = notes.draft!;
  const [text, setText] = useState(draft.text);
  const ready = text.trim() !== '';
  const save = () => { if (ready) notes.save(text.trim()); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-2 border-y border-sky-deep bg-sky-night px-4 py-3">
      <textarea
        autoFocus
        aria-label={draft.line ? tr(`ملاحظة على سطر ${draft.line}`, `Note on line ${draft.line}`) : tr(`ملاحظة على ${draft.path}`, `Note on ${draft.path}`)}
        dir={dirOf(text)}
        value={text}
        rows={2}
        maxLength={4000}
        placeholder={tr('شنو تريده يغيّر هنا؟', 'What should change here?')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            notes.begin(null);
          }
        }}
        className={`${textInput} max-w-[720px] resize-y`}
      />
      <div className="flex gap-2">
        <button type="submit" disabled={!ready} className={`${buttons.solid} !px-3 !py-1.5`}>{tr('احفظ الملاحظة', 'Save note')}</button>
        <button type="button" onClick={() => notes.begin(null)} className={`${buttons.ghost} !py-1.5`}>{tr('إلغاء', 'Cancel')}</button>
      </div>
    </form>
  );
}

export function NoteFileButton({ path }: { path: string }) {
  const notes = useContext(NotesContext)!;
  return <IconButton small label={tr('ملاحظة على الملف كله', 'Note on the whole file')} onClick={() => notes.begin({ path, line: null, removed: false, code: '', text: '' })}><MessageSquarePlus size={14} /></IconButton>;
}

// كل ملاحظات الملف تحت اسمه، حتى لو الفرق مسدود أو السطر ما عاد موجود
export function FileNotes({ path }: { path: string }) {
  const notes = useContext(NotesContext)!;
  const { draft } = notes;
  const mine = notes.list.filter((n) => n.path === path);
  const adding = draft?.path === path && draft.line === null && !draft.id;
  if (!mine.length && !adding) return null;
  return (
    <div className="border-t border-line">
      {adding && <NoteEditor key="new" notes={notes} />}
      <ul className="divide-y divide-line">
        {mine.map((n) => (draft?.id === n.id ? <li key={n.id}><NoteEditor notes={notes} /></li> : (
          <li key={n.id} className="flex items-start gap-2.5 bg-sky-night/60 py-2 pe-2 ps-4 text-[13px] leading-relaxed">
            <MessageSquareText size={14} className="mt-1 shrink-0 text-sky" />
            <p dir={dirOf(n.text)} className="min-w-0 flex-1 whitespace-pre-wrap text-ink wrap-anywhere">{n.text}</p>
            {n.line !== null && <span className="mt-0.5 shrink-0 text-xs text-ink-subtle">{tr('سطر ', 'Line ')}{n.line}{n.removed && tr(' (محذوف)', ' (removed)')}</span>}
            <IconButton small label={tr('عدّل الملاحظة', 'Edit note')} onClick={() => notes.begin(n)}><Pencil size={13} /></IconButton>
            <IconButton small label={tr('احذف الملاحظة', 'Delete note')} onClick={() => notes.remove(n.id)}><Trash2 size={13} /></IconButton>
          </li>
        )))}
      </ul>
    </div>
  );
}
