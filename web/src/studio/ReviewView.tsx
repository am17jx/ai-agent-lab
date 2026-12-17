// المراجعة: تغييرات المشروع و commit إلها، والنسخ المعزولة: شنو تغيّر بيها، وشنو يندمج
import { Check, GitCommitHorizontal, GitMerge, GitPullRequestArrow, Trash2, Undo2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { api, errorCode, errorText, urls } from './client';
import { CopyTestsBox, isStale } from './CopyTests';
import { dirOf } from './direction';
import { NOUNS, ago, count } from './format';
import { Forward } from './Forward';
import { tr } from './lang';
import { FileNotes, NoteFileButton, NotesContext, useNotes } from './Notes';
import { ChangeRow, GitDiff } from './Panel';
import { ConfirmDialog, Delta, Nucleus, PathText, attempt, buttons, textInput, toast, useNow } from './parts';
import { invalidate, useQuery } from './query';
import { formatRoute, go, type Route } from './route';
import { Blank, Crumb, Heading, Problem, SectionPage, Waiting } from './Section';
import { CONFLICTS } from './text';
import type { ChangedFile, Changes, ConflictWhy, CopyInfo, CopyTests, Project } from './types';
import { useTrusted } from './useTrusted';

const ownerRoute = (pid: string, o: CopyInfo['owners'][number]): Route => (o.type === 'team' ? { page: 'project', pid, team: o.id } : { page: 'project', pid, chat: o.id });
const copyTitle = (c: CopyInfo) => c.owners[0]?.title.split('\n')[0] || tr('مهمة بدون عنوان', 'Untitled task');

// git تغيّر: كل اللي ينعرض منه ينطلب من جديد، حتى لو الإشعار تأخر
const refresh = (pid: string) => invalidate((key) => key.startsWith(urls.project(pid)) && /\/(dir|file|changes|diff|copies)\b/.test(key));

export function ReviewView({ project, item }: { project: Project; item?: string }) {
  return item ? <CopyReview key={item} project={project} id={item} /> : <ReviewHome project={project} />;
}

// ---- قائمة ملفات وية اختيار ----
function FileList({ pid, copy, files, picked, onPick, extra, tools }: {
  pid: string;
  copy?: string;
  files: ChangedFile[];
  picked: Set<string>;
  onPick: (paths: string[], on: boolean) => void;
  extra?: (file: ChangedFile) => ReactNode;
  tools?: (file: ChangedFile) => ReactNode;
}) {
  const on = files.filter((f) => picked.has(f.path)).length;
  return (
    <div>
      {files.length > 1 && (
        <label className="mb-2 flex w-fit cursor-pointer items-center gap-3 ps-3 text-xs text-ink-subtle hover:text-ink">
          <input type="checkbox" checked={on === files.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < files.length; }} onChange={(e) => onPick(files.map((f) => f.path), e.target.checked)} className="size-4 accent-cerulean" />{tr(' حدد الكل', ' Select all')}
        </label>
      )}
      <ul className="overflow-clip rounded-[16px] border border-line [&>li:last-child]:border-b-0">
        {files.map((f) => (
          <ChangeRow
            key={f.path}
            file={f}
            lead={<input type="checkbox" aria-label={tr(`اختار ${f.path}`, `Select ${f.path}`)} checked={picked.has(f.path)} onChange={(e) => onPick([f.path], e.target.checked)} className="ms-3 size-4 shrink-0 accent-cerulean" />}
            tools={tools?.(f)}
            below={extra?.(f)}
          >
            <GitDiff pid={pid} path={f.path} copy={copy} />
          </ChangeRow>
        ))}
      </ul>
    </div>
  );
}

const toggled = (old: Set<string>, paths: string[], on: boolean) => {
  const next = new Set(old);
  for (const p of paths) {
    if (on) next.add(p);
    else next.delete(p);
  }
  return next;
};

// ---- الصفحة الأولى ----
function ReviewHome({ project }: { project: Project }) {
  const pid = project.id;
  const copies = useQuery<{ copies: CopyInfo[] }>(urls.copies(pid));
  const list = copies.data?.copies ?? [];
  return (
    <SectionPage icon={GitPullRequestArrow} title={tr('المراجعة', 'Review')} note={tr('شغل الـ Agents بالنسخ المعزولة ينتظرك هنا: شوف الفروقات، وادمج اللي يعجبك بمشروعك، وبعدها سوّي commit.', 'What the agents did in isolated copies waits for you here: look at the diffs, merge what you like into your project, then commit.')}>
      <section aria-label={tr('النسخ المعزولة', 'Isolated copies')}>
        <Heading>{tr('النسخ المعزولة', 'Isolated copies')}</Heading>
        {!copies.data ? (copies.error ? <Problem error={copies.error} /> : <Waiting />) : list.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-[18px] surface">{list.map((c) => <CopyRow key={c.id} pid={pid} copy={c} />)}</ul>
        ) : <Blank icon={GitMerge} title={tr('ما في نسخ هسه', 'No copies right now')}>{tr('كل مهمة تبديها و«نسخة معزولة» شغالة تحت مربع الكتابة، تبين هنا وية تغييراتها.', 'Every task you start with “Isolated copy” turned on under the message box shows up here with its changes.')}</Blank>}
      </section>
      <ProjectChanges project={project} />
    </SectionPage>
  );
}

function CopyRow({ pid, copy }: { pid: string; copy: CopyInfo }) {
  const now = useNow();
  const title = copyTitle(copy);
  return (
    <li>
      <a href={formatRoute({ page: 'project', pid, section: 'review', item: copy.id })} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-raised">
        <Nucleus state={copy.busy ? 'running' : copy.error ? 'error' : copy.files ? 'done' : 'idle'} size={17} />
        <span className="min-w-0 flex-1">
          <span dir={dirOf(title)} className="block truncate text-page text-[14px] text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-ink-subtle">
            {[copy.owners[0]?.type === 'team' ? tr('فريق', 'Team') : tr('Agent واحد', 'One agent'), copy.error ?? (copy.busy ? tr('يشتغل هسه', 'Working now') : copy.files ? tr(`للمراجعة: ${count(copy.files, NOUNS.file)}`, `To review: ${count(copy.files, NOUNS.file)}`) : tr('ما بيها شي جديد', 'Nothing new in it')), ago(copy.createdAt, now)].join(' · ')}
          </span>
        </span>
        <Delta added={copy.added} removed={copy.removed} />
        <Forward size={15} className="shrink-0 text-ink-subtle" />
      </a>
    </li>
  );
}

// ---- تغييرات المشروع نفسه و commit ----
function ProjectChanges({ project }: { project: Project }) {
  const pid = project.id;
  const trusted = useTrusted(project);
  const { data, error } = useQuery<Changes>(urls.changes(pid));
  const [picked, setPicked] = useState(() => new Set<string>()); // ما نختار عنه: ممكن بيها ملفات ما يريدها
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const files = data?.files ?? [];
  const chosen = files.filter((f) => picked.has(f.path)).map((f) => f.path);
  const commit = async () => {
    setBusy(true);
    setFailure('');
    const done = await trusted(() => api.commit(pid, chosen, message).catch((err) => {
      if (errorCode(err) === 'NEEDS_TRUST') throw err;
      setFailure(errorText(err)); // مخرجات فحوصات المشروع ممكن طويلة، فتبقى قدامه
      return null;
    }));
    setBusy(false);
    if (!done) return;
    setMessage('');
    setPicked(new Set());
    refresh(pid);
    toast(tr(`صار الـ commit ${done.commit}: ${count(done.files, NOUNS.file)}`, `Committed ${done.commit}: ${count(done.files, NOUNS.file)}`), 'info');
  };
  return (
    <section aria-label={tr('تغييرات مشروعك', "Your project's changes")}>
      <Heading aside={data?.branch && <bdi dir="ltr" className="font-mono text-xs text-ink-subtle">{data.branch}</bdi>}>{tr('تغييرات مشروعك اللي بعدها بدون commit', "Changes in your project that aren't committed yet")}</Heading>
      {!data && (error ? <Problem error={error} /> : <Waiting />)}
      {data && !data.repo && <p className="text-[13px] leading-relaxed text-ink-subtle">{data.untrusted ? tr('إعدادات git بهذا المشروع تحتاج موافقتك أول، من إعدادات المشروع.', "This project's git settings need your approval first, in project settings.") : tr('هذا المجلد مو بـ git، فما في commit ولا نسخ معزولة. شغّل git init بيه حتى يشتغلون.', "This folder isn't a git repository, so there are no commits or isolated copies. Run git init in it to use them.")}</p>}
      {data?.repo && !files.length && <p className="text-[13px] text-ink-subtle">{tr('كل شي محفوظ بآخر commit.', 'Everything is saved in the last commit.')}</p>}
      {files.length > 0 && (
        <div className="space-y-3">
          <FileList pid={pid} files={files} picked={picked} onPick={(paths, on) => setPicked((old) => toggled(old, paths, on))} />
          <form onSubmit={(e) => { e.preventDefault(); commit(); }} className="space-y-2.5">
            <textarea aria-label={tr('وصف الـ commit', 'Commit message')} dir={dirOf(message)} value={message} rows={2} maxLength={5000} placeholder={tr('شنو تغيّر؟ (وصف الـ commit)', 'What changed? (commit message)')} onChange={(e) => setMessage(e.target.value)} className={`${textInput} resize-y`} />
            {failure && <pre role="alert" dir={dirOf(failure)} className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs leading-relaxed text-danger wrap-anywhere">{failure}</pre>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy || !chosen.length || !message.trim()} className={buttons.solid}><GitCommitHorizontal size={15} /> {busy ? tr('يسوي commit…', 'Committing…') : chosen.length ? `commit ${count(chosen.length, NOUNS.file)}` : 'commit'}</button>
              <span className="text-xs text-ink-subtle">{tr('ينحفظ عندك بس، وما ينرفع لأي مكان.', "It's saved on your computer only, and isn't pushed anywhere.")}</span>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

// ---- نسخة وحدة ----
type Asking = 'remove' | 'discard' | 'undo';

function CopyReview({ project, id }: { project: Project; id: string }) {
  const pid = project.id;
  const trusted = useTrusted(project);
  const info = useQuery<{ copies: CopyInfo[] }>(urls.copies(pid)).data?.copies.find((c) => c.id === id);
  const { data, error } = useQuery<Changes>(urls.changes(pid, id));
  const [left, setLeft] = useState(() => new Set<string>()); // اللي شال عنه العلامة: الكل مختار من البداية
  const [conflicts, setConflicts] = useState<Record<string, ConflictWhy>>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const files = useMemo(() => data?.files ?? [], [data]);
  const picked = useMemo(() => new Set(files.filter((f) => !left.has(f.path)).map((f) => f.path)), [files, left]);
  const chosen = [...picked];
  const home: Route = { page: 'project', pid, section: 'review' };
  const notes = useNotes(id);
  const tests = useQuery<CopyTests>(info ? urls.copyTests(pid, id) : null).data;
  const job = tests?.job;
  const failed = job?.status === 'failed' && job.step === 'test' && !isStale(tests!);

  // الملاحظات (ومخرجات الاختبار الفاشل إذا انطلبت) ترجع للي سوّى الشغل
  const sendBack = async (run?: string) => {
    setBusy(true);
    const sent = await trusted(() => api.sendNotes(pid, id, notes.list, run));
    setBusy(false);
    if (!sent) return;
    notes.clear();
    refresh(pid);
    toast(sent.type === 'team' ? tr('وصلت للفريق، ويكمل بنفس النسخة', 'The team has it, and continues in the same copy') : tr('وصلت للـ Agent، ويكمل بنفس النسخة', 'The agent has it, and continues in the same copy'), 'info');
  };

  const merge = async (paths: string[], force: string[] = []) => {
    setBusy(true);
    const done = await trusted(() => api.mergeCopy(pid, id, paths, force));
    setBusy(false);
    if (!done) return;
    setConflicts((old) => ({ ...Object.fromEntries(Object.entries(old).filter(([p]) => !paths.includes(p))), ...Object.fromEntries(done.conflicts.map((c) => [c.path, c.why])) }));
    refresh(pid);
    if (done.merged.length) toast(tr(`وصل لمشروعك ${count(done.merged.length, NOUNS.file)}${done.combined.length ? `، منها ${done.combined.length} اندمجت وية تعديلاتك` : ''}`, `${count(done.merged.length, NOUNS.file)} merged into your project${done.combined.length ? `, ${done.combined.length} of them combined with your own edits` : ''}`), 'info');
  };
  const act = async (work: Promise<unknown>, text: string) => {
    if ((await attempt(work)) === undefined) return false;
    refresh(pid);
    toast(text, 'info');
    return true;
  };

  const title = info ? copyTitle(info) : tr('نسخة معزولة', 'Isolated copy');
  const still = info?.busy === true;
  return (
    <SectionPage
      icon={GitPullRequestArrow}
      title={<Crumb href={formatRoute(home)} parent={tr('المراجعة', 'Review')}>{title}</Crumb>}
      note={still ? tr('الـ Agent بعده يشتغل بهاي النسخة. تكدر تشوف التغييرات، والدمج ينفتح لما يخلص.', 'The agent is still working in this copy. You can look at the changes, and merging opens when it finishes.') : tr('هاي التغييرات بالنسخة بس. اللي تختاره ينكتب بملفات مشروعك، وتعديلاتك بنفس الملفات ما تضيع.', "These changes are only in the copy. What you choose is written to your project's files, and your own edits in the same files aren't lost.")}
      actions={(
        <>
          {info?.owners.map((o) => <a key={o.id} href={formatRoute(ownerRoute(pid, o))} className={buttons.ghost}>{o.type === 'team' ? tr('افتح الفريق', 'Open the team') : tr('افتح المحادثة', 'Open the chat')}</a>)}
          {!!info?.undo && <button type="button" disabled={busy || still} onClick={() => setAsking('undo')} className={buttons.outline}><Undo2 size={14} />{tr(' تراجع عن آخر دمج', ' Undo last merge')}</button>}
          <button type="button" disabled={busy || still || !info} onClick={() => setAsking('remove')} className={buttons.danger}><Trash2 size={14} />{tr(' احذف النسخة', ' Delete copy')}</button>
        </>
      )}
      footer={files.length > 0 && (
        <div role="region" aria-label={tr('الملفات المختارة', 'Selected files')} className="border-t border-line-strong bg-panel">
          <div className="mx-auto flex max-w-[980px] flex-wrap items-center gap-2 px-5 py-3">
            <span className="me-auto text-[13px] text-ink">{chosen.length ? tr(`${count(chosen.length, NOUNS.file)} من ${files.length}`, `${count(chosen.length, NOUNS.file)} of ${files.length}`) : tr('ما مختار شي', 'Nothing selected')}{failed && <span className="text-amber">{tr(' · الاختبارات فشلت', ' · tests failed')}</span>}</span>
            {notes.list.length > 0 && <button type="button" disabled={busy || still || !info?.owners.length} title={info && !info.owners.length ? tr('المحادثة اللي سوّت هذا الشغل انحذفت', 'The chat that did this work was deleted') : still ? tr('الـ Agent بعده يشتغل', 'The agent is still working') : undefined} onClick={() => sendBack()} className={buttons.solid}><Undo2 size={14} />{tr(' رجّع ', ' Send ')}{count(notes.list.length, NOUNS.note)}{tr(' للـ Agent', ' back to the agent')}</button>}
            <button type="button" disabled={busy || still || !chosen.length} onClick={() => setAsking('discard')} className={buttons.ghost}>{tr('ارفضها', 'Reject')}</button>
            <button type="button" disabled={busy || still || !chosen.length} onClick={() => merge(chosen)} className={buttons.primary}><GitMerge size={15} /> {busy ? tr('يدمج…', 'Merging…') : tr('ادمج بمشروعي', 'Merge into my project')}</button>
          </div>
        </div>
      )}
    >
      {!data && (error ? <Problem error={error} /> : <Waiting />)}
      {data && !files.length && (
        <Blank icon={Check} title={info?.undo ? tr('كل شي اندمج بمشروعك', 'Everything is merged into your project') : tr('ما في تغييرات بهاي النسخة', 'No changes in this copy')}>
          {info?.undo ? <>{tr('شوف التغييرات وسوّيلها commit من ', 'See the changes and commit them on the ')}<a href={formatRoute(home)} className="text-sky hover:text-sky-light">{tr('صفحة المراجعة', 'Review page')}</a>{tr('. إذا خلصت المهمة، احذف النسخة.', '. If the task is finished, delete the copy.')}</> : still ? tr('أول ما يعدّل ملف يبين هنا.', 'Files show up here as soon as it edits them.') : tr('ما تحتاجها بعد؟ احذفها.', "Don't need it anymore? Delete it.")}
        </Blank>
      )}
      {info && tests && <CopyTestsBox pid={pid} id={id} tests={tests} busy={busy || still} canSend={info.owners.length > 0} notes={notes.list.length} onSendBack={sendBack} trusted={trusted} />}
      {files.length > 0 && (
        <NotesContext value={notes}>
        {!still && <p className="text-xs text-ink-subtle">{tr('ما عجبك شي؟ اضغط على رقم السطر واكتب ملاحظتك، وبعدها رجّعها للـ Agent ويعدّل بنفس النسخة.', "Don't like something? Click a line number and write your note, then send it back and the agent edits the same copy.")}</p>}
        <FileList
          pid={pid}
          copy={id}
          files={files}
          picked={picked}
          onPick={(paths, on) => setLeft((old) => toggled(old, paths, !on))}
          tools={(f) => <NoteFileButton path={f.path} />}
          extra={(f) => <><FileNotes path={f.path} />{conflicts[f.path] && (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-amber/25 bg-amber/5 px-4 py-2 text-[13px] leading-relaxed text-amber">
              <span className="min-w-[200px] flex-1">{CONFLICTS[conflicts[f.path]]}</span>
              {conflicts[f.path] !== 'special' && <button type="button" disabled={busy || still} onClick={() => merge([f.path], [f.path])} className={`${buttons.outline} !px-3 !py-1.5`}>{tr('خذ نسخة الـ Agent', "Take the agent's version")}</button>}
            </div>
          )}</>}
        />
        </NotesContext>
      )}

      {asking === 'discard' && (
        <ConfirmDialog title={tr('ترفض هاي التغييرات؟', 'Reject these changes?')} action={tr('ارفضها', 'Reject')} onConfirm={() => act(api.discardCopy(pid, id, chosen), tr('انلغت من النسخة', 'Removed from the copy'))} onClose={() => setAsking(null)}>
          {count(chosen.length, NOUNS.file)}{tr(' بالنسخة ترجع مثل ما كانت، وشغل الـ Agent بيها يضيع. ملفات مشروعك ما تتأثر.', " in the copy will go back to how they were, and the agent's work in them is lost. Your project's files aren't affected.")}
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">{chosen.map((p) => <li key={p} className="flex"><PathText path={p} /></li>)}</ul>
        </ConfirmDialog>
      )}
      {asking === 'undo' && info && (
        <ConfirmDialog title={tr('تتراجع عن آخر دمج؟', 'Undo the last merge?')} action={tr('تراجع', 'Undo')} onConfirm={() => act(api.undoMerge(pid, id), tr('رجعت ملفات مشروعك مثل ما كانت قبل الدمج', "Your project's files are back to how they were before the merge"))} onClose={() => setAsking(null)}>
          {count(info.undo, NOUNS.file)}{tr(' بمشروعك ترجع مثل ما كانت قبل الدمج، والتغييرات ترجع تنتظرك بالنسخة.', ' in your project will go back to how they were before the merge, and the changes wait for you in the copy again.')}
        </ConfirmDialog>
      )}
      {asking === 'remove' && (
        <ConfirmDialog
          title={tr('تحذف النسخة؟', 'Delete the copy?')}
          action={tr('احذفها', 'Delete')}
          onConfirm={async () => { if (await act(api.removeCopy(pid, id), tr('انحذفت النسخة', 'Copy deleted'))) go(home, { replace: true }); }}
          onClose={() => setAsking(null)}
        >
          {files.length > 0 && <p className="mb-2 text-danger">{tr('بيها ', 'It has ')}{count(files.length, NOUNS.file)}{tr(' ما اندمجت، وتضيع وياها.', " that weren't merged, and they're lost with it.")}</p>}
          {tr('مشروعك واللي اندمج بيه ما يتأثر. كلام المهمة يبقى للقراءة، بس ما تكدر تكمله.', "Your project and what was merged into it aren't affected. The task's conversation stays readable, but you can't continue it.")}
        </ConfirmDialog>
      )}
    </SectionPage>
  );
}
