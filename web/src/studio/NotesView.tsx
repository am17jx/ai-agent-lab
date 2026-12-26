// ملاحظات ومهام المشروع: اللي تريد تضيفه أو تسويه بعدين. المهمة تنرسل للـ Agent كمحادثة جديدة بضغطة
import { ChevronDown, ListTodo, NotebookPen, Pencil, Sparkles, StickyNote, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { replaceDraft } from './drafts';
import { NOUNS, ago, count } from './format';
import { tr } from './lang';
import { IconButton, Segmented, attempt, buttons, textInput, useNow } from './parts';
import { useQuery } from './query';
import { go } from './route';
import { Blank, Heading, Problem, SectionPage, Waiting } from './Section';
import type { NoteList, Project, ProjectNote } from './types';

type Kind = ProjectNote['kind'];
const MAX_TEXT = 8000;

// Ctrl+Enter يحفظ، و Escape يلغي
const keys = (save: () => void, cancel?: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    save();
  }
  if (e.key === 'Escape' && cancel) {
    e.stopPropagation();
    cancel();
  }
};

export function NotesView({ project }: { project: Project }) {
  const pid = project.id;
  const { data, error } = useQuery<NoteList>(urls.notes(pid));
  const list = data?.notes;
  const open = list?.filter((n) => n.kind === 'task' && !n.done) ?? [];
  const done = (list?.filter((n) => n.kind === 'task' && n.done) ?? []).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const notes = (list?.filter((n) => n.kind === 'note') ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
  const [showDone, setShowDone] = useState(false);

  return (
    <SectionPage
      icon={NotebookPen}
      title={tr('الملاحظات والمهام', 'Notes & tasks')}
      note={tr('اكتب هنا أي شي تريد تضيفه أو تسويه بالمشروع حتى ما تنساه. المهمة تقدر تنطيها للـ Agent بضغطة، وتبقى هنا لحد ما تأشر عليها خلصت.', "Write down anything you want to add or do in this project so you don't forget it. You can hand a task to the agent in one click, and it stays here until you tick it done.")}
    >
      <NewNote pid={pid} />
      {!list && (error ? <Problem error={error} /> : <Waiting />)}
      {list && list.length === 0 && (
        <Blank icon={ListTodo} title={tr('بعد ما كتبت شي', 'Nothing written yet')}>
          {tr('اكتب فوق مهمة مثل «أضيف صفحة تسجيل دخول»، أو ملاحظة تريد ترجعلها بعدين.', 'Write a task above, like "Add a sign-in page", or a note you want to come back to.')}
        </Blank>
      )}
      {list && list.length > 0 && (
        <>
          <section aria-label={tr('المهام', 'Tasks')}>
            <Heading aside={open.length > 0 && <span className="text-xs text-ink-subtle">{count(open.length, NOUNS.task)}{tr(' باقية', ' left')}</span>}>{tr('المهام', 'Tasks')}</Heading>
            {open.length === 0 && <p className="rounded-[14px] border border-dashed border-line-strong px-4 py-4 text-center text-[13px] text-ink-subtle">{done.length ? tr('كل المهام خلصت', 'All tasks are done') : tr('ماكو مهام', 'No tasks')}</p>}
            {open.length > 0 && <ul className="space-y-2">{open.map((n) => <NoteRow key={n.id} pid={pid} note={n} />)}</ul>}
            {done.length > 0 && (
              <div className="mt-3">
                <button type="button" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} className="flex items-center gap-1.5 text-[13px] text-ink-subtle hover:text-ink">
                  <ChevronDown size={15} className={`transition-transform ${showDone ? 'rotate-180' : ''}`} />
                  {tr('خلصت', 'Done')} <span className="tabular-nums">{done.length}</span>
                </button>
                {showDone && <ul className="mt-2 space-y-2">{done.map((n) => <NoteRow key={n.id} pid={pid} note={n} />)}</ul>}
              </div>
            )}
          </section>
          <section aria-label={tr('الملاحظات', 'Notes')}>
            <Heading>{tr('الملاحظات', 'Notes')}</Heading>
            {notes.length === 0
              ? <p className="rounded-[14px] border border-dashed border-line-strong px-4 py-4 text-center text-[13px] text-ink-subtle">{tr('ماكو ملاحظات', 'No notes')}</p>
              : <ul className="grid gap-2 sm:grid-cols-2">{notes.map((n) => <NoteRow key={n.id} pid={pid} note={n} />)}</ul>}
          </section>
        </>
      )}
    </SectionPage>
  );
}

function NewNote({ pid }: { pid: string }) {
  const [kind, setKind] = useState<Kind>('task');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = text.trim() !== '' && !busy;
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    const made = await attempt(api.addNote(pid, { kind, text: text.trim() }));
    setBusy(false);
    if (made) setText('');
  };
  return (
    <form onSubmit={save} className="space-y-2.5 rounded-[18px] border border-line-strong bg-panel p-4">
      <Segmented label={tr('النوع', 'Kind')} value={kind} onChange={setKind} options={[{ value: 'task', label: tr('مهمة', 'Task') }, { value: 'note', label: tr('ملاحظة', 'Note') }]} />
      <textarea
        aria-label={kind === 'task' ? tr('المهمة الجديدة', 'New task') : tr('الملاحظة الجديدة', 'New note')}
        dir={dirOf(text)}
        value={text}
        rows={3}
        maxLength={MAX_TEXT}
        placeholder={kind === 'task' ? tr('شنو تريد تضيف أو تسوي؟', 'What do you want to add or do?') : tr('اكتب ملاحظتك…', 'Write your note…')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={keys(() => void save())}
        className={`${textInput} resize-y`}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-ink-subtle">{tr('Ctrl+Enter يحفظ', 'Ctrl+Enter saves')}</span>
        <button type="submit" disabled={!ready} className={buttons.solid}>{kind === 'task' ? tr('أضف المهمة', 'Add task') : tr('أضف الملاحظة', 'Add note')}</button>
      </div>
    </form>
  );
}

function NoteRow({ pid, note }: { pid: string; note: ProjectNote }) {
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const task = note.kind === 'task';
  const change = (changes: Parameters<typeof api.updateNote>[2]) => attempt(api.updateNote(pid, note.id, changes));
  // المهمة تصير أول رسالة بمحادثة جديدة، والمستخدم يراجعها ويرسلها هو
  const start = () => {
    replaceDraft(`new:${pid}`, note.text);
    go({ page: 'project', pid });
  };

  if (editing) return <li><EditNote note={note} onSave={async (text) => { if (await change({ text })) setEditing(false); }} onCancel={() => setEditing(false)} /></li>;
  return (
    <li className={`group flex items-start gap-3 rounded-[14px] border border-line bg-panel px-4 py-3 ${task && note.done ? 'opacity-60' : ''}`}>
      {task
        ? <input type="checkbox" aria-label={note.done ? tr(`رجّعها مو خالصة: ${note.text}`, `Mark not done: ${note.text}`) : tr(`خلصت: ${note.text}`, `Done: ${note.text}`)} checked={note.done} onChange={(e) => change({ done: e.target.checked })} className="mt-1 size-4 shrink-0 accent-cerulean" />
        : <StickyNote size={16} aria-hidden className="mt-1 shrink-0 text-sky" />}
      <div className="min-w-0 flex-1">
        <p dir={dirOf(note.text)} className={`whitespace-pre-wrap text-[14px] leading-relaxed text-ink wrap-anywhere ${task && note.done ? 'line-through' : ''}`}>{note.text}</p>
        <p className="mt-1 text-xs text-ink-subtle">{task && note.done && note.doneAt ? tr(`خلصت ${ago(note.doneAt, now)}`, `Done ${ago(note.doneAt, now)}`) : ago(note.updatedAt, now)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {task && !note.done && <button type="button" onClick={start} title={tr('افتح محادثة جديدة بيها هاي المهمة', 'Open a new chat with this task')} className={`${buttons.ghost} !px-2 !py-1 text-[12.5px]`}><Sparkles size={14} />{tr(' نفّذها', ' Do it')}</button>}
        <IconButton small label={tr('عدّل', 'Edit')} onClick={() => setEditing(true)}><Pencil size={13} /></IconButton>
        <IconButton small label={tr('احذف', 'Delete')} onClick={() => attempt(api.deleteNote(pid, note.id))}><Trash2 size={13} /></IconButton>
      </div>
    </li>
  );
}

function EditNote({ note, onSave, onCancel }: { note: ProjectNote; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(note.text);
  const ready = text.trim() !== '';
  const save = () => { if (ready) onSave(text.trim()); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-2 rounded-[14px] border border-sky-deep bg-sky-night px-4 py-3">
      <textarea
        autoFocus
        aria-label={tr('عدّل النص', 'Edit the text')}
        dir={dirOf(text)}
        value={text}
        rows={3}
        maxLength={MAX_TEXT}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={keys(save, onCancel)}
        className={`${textInput} resize-y`}
      />
      <div className="flex gap-2">
        <button type="submit" disabled={!ready} className={`${buttons.solid} !px-3 !py-1.5`}>{tr('احفظ', 'Save')}</button>
        <button type="button" onClick={onCancel} className={`${buttons.ghost} !py-1.5`}>{tr('إلغاء', 'Cancel')}</button>
      </div>
    </form>
  );
}
