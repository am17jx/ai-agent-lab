// إعدادات المشروع: اسمه، والثقة بيه، والموافقات الدائمة، وإزالته من القائمة
import { ShieldCheck, ShieldAlert, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, urls } from './client';
import { dirOf } from './direction';
import { tr } from './lang';
import { ConfirmDialog, CopyButton, Dialog, IconButton, attempt, buttons, textInput, toast } from './parts';
import { showPath } from './paths';
import { invalidate, patchData } from './query';
import { go } from './route';
import { AutoRunList, setTrust } from './TrustDialog';
import { riskyGit } from './trust';
import type { Project } from './types';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <h3 className="text-[13px] font-medium text-ink-muted">{title}</h3>
      {children}
    </section>
  );
}

function TrustPart({ project, onAsk }: { project: Project; onAsk: () => void }) {
  if (!project.autoRun.length) return <p className="text-[13.5px] leading-relaxed text-ink-subtle">{tr('ما بيه إعدادات تشتغل لوحدها، فما يحتاج قرار منك.', "It has no settings that run by themselves, so there's nothing for you to decide.")}</p>;
  const trusted = project.trusted === true;
  return (
    <>
      <p className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-ink">
        {trusted ? <ShieldCheck size={16} className="mt-1 shrink-0 text-sky" /> : <ShieldAlert size={16} className="mt-1 shrink-0 text-amber" />}
        {trusted ? tr('تثق بيه، وإعداداته تنحمّل وية كل محادثة.', 'You trust it, and its settings load with every chat.') : project.trusted === null ? tr('بعدك ما قررت، والـ Agent ينتظر قرارك.', "You haven't decided yet, and the agent is waiting for your decision.") : riskyGit(project) ? tr('مفتوح للتصفح بس، والـ Agent ما يشتغل بيه.', "Open for browsing only. The agent doesn't work in it.") : tr('يشتغل بدون إعدادات المشروع.', "Works without the project's settings.")}
      </p>
      {trusted ? (
        <>
          <AutoRunList items={project.autoRun} />
          <button type="button" onClick={async () => { if (await setTrust(project, false)) toast(tr('انشالت الثقة. المحادثات الجاية تبدي بدون إعدادات المشروع', "Trust removed. New chats start without the project's settings"), 'info'); }} className={buttons.outline}>{tr('شيل الثقة', 'Remove trust')}</button>
        </>
      ) : <button type="button" onClick={onAsk} className={buttons.outline}>{tr('راجع إعداداته وقرر', 'Review its settings and decide')}</button>}
    </>
  );
}

export function ProjectSettings({ project, onAskTrust, onClose }: { project: Project; onAskTrust: () => void; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const [removing, setRemoving] = useState(false);
  const save = (next: Project | undefined) => {
    if (next) patchData<Project>(urls.project(project.id), () => next);
    return next;
  };
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (save(await attempt(api.updateProject(project.id, { name: name.trim() })))) invalidate((key) => key === urls.projects);
  };
  const changed = name.trim() !== '' && name.trim() !== project.name;
  return (
    <Dialog title={tr('إعدادات المشروع', 'Project settings')} onClose={onClose}>
      <div className="min-h-0 space-y-5 overflow-y-auto px-6 pb-6">
        <Part title={tr('الاسم', 'Name')}>
          <form onSubmit={rename} className="flex gap-2">
            <input dir={dirOf(name)} aria-label={tr('اسم المشروع', 'Project name')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={textInput} />
            {changed && <button type="submit" className={buttons.solid}>{tr('احفظ', 'Save')}</button>}
          </form>
          <p className="flex items-start gap-1.5 text-ink-subtle"><bdi dir="ltr" className="min-w-0 pt-1 font-mono text-xs leading-relaxed wrap-anywhere">{showPath(project.path)}</bdi><CopyButton text={showPath(project.path)} label={tr('انسخ المسار', 'Copy path')} /></p>
        </Part>

        <Part title={tr('إعدادات تشتغل لوحدها', 'Settings that run by themselves')}><TrustPart project={project} onAsk={onAskTrust} /></Part>

        <Part title={tr('الموافقات الدائمة', 'Permanent approvals')}>
          {project.rules.length ? (
            <>
              <p className="text-xs leading-relaxed text-ink-subtle">{tr('أشياء اخترت «اسمح دائمًا» عليها، فالـ Agent يسويها بهذا المشروع بدون ما يسألك.', 'Things you chose “Always allow” for. The agent does them in this project without asking you.')}</p>
              <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-panel">
                {project.rules.map((rule) => (
                  <li key={rule} className="flex items-center gap-2 py-1 pe-1.5 ps-3.5">
                    <bdi dir="ltr" className="min-w-0 flex-1 text-end font-mono text-[12.5px] text-ink-muted wrap-anywhere">{rule}</bdi>
                    <IconButton small label={tr(`شيل الموافقة على ${rule}`, `Remove approval for ${rule}`)} onClick={async () => save(await attempt(api.setRules(project.id, project.rules.filter((r) => r !== rule))))}><X size={14} /></IconButton>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-[13.5px] leading-relaxed text-ink-subtle">{tr('ما في. لما تضغط «اسمح دائمًا» على طلب، ينحفظ هنا وتكدر تشيله.', "None. When you press “Always allow” on a request, it's saved here and you can remove it.")}</p>}
        </Part>

        <Part title={tr('القائمة', 'List')}><button type="button" onClick={() => setRemoving(true)} className={buttons.danger}>{tr('شيل المشروع من القائمة', 'Remove the project from the list')}</button></Part>
      </div>
      {removing && <RemoveProject project={project} onClose={() => setRemoving(false)} />}
    </Dialog>
  );
}

export function RemoveProject({ project, onClose }: { project: Project; onClose: () => void }) {
  const remove = async () => {
    if ((await attempt(api.removeProject(project.id))) === undefined) return;
    go({ page: 'projects' });
    invalidate((key) => key === urls.projects);
  };
  return (
    <ConfirmDialog title={<>{tr('تشيل «', 'Remove “')}<bdi>{project.name}</bdi>{tr('» من القائمة؟', '” from the list?')}</>} action={tr('شيله', 'Remove')} onConfirm={remove} onClose={onClose}>
      {tr('يطلع من القائمة بس، وأي شغل جاري بيه يتوقف. المجلد وملفاته ومحادثاته تبقى على جهازك، وتكدر تفتحه من جديد.', 'It only leaves the list, and any work running in it stops. The folder, its files and its chats stay on your computer, and you can open it again.')}
    </ConfirmDialog>
  );
}
