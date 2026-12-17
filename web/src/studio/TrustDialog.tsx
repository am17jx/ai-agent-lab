// قبل ما يشتغل الـ Agent بمشروع بيه إعدادات تشتغل لوحدها: المستخدم يشوف شنو هي، ويقرر
import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { api, urls } from './client';
import { tr } from './lang';
import { Dialog, attempt, buttons } from './parts';
import { patchData, invalidate } from './query';
import { AUTO_RUN } from './text';
import { blocked, riskyGit } from './trust';
import type { AutoRunItem, Project } from './types';

export async function setTrust(project: Project, trusted: boolean): Promise<Project | undefined> {
  const next = await attempt(api.updateProject(project.id, { trusted }));
  if (!next) return undefined;
  patchData<Project>(urls.project(project.id), () => next);
  invalidate((key) => key === urls.projects || key === urls.changes(project.id));
  return next;
}

export function AutoRunList({ items }: { items: AutoRunItem[] }) {
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
      {items.map((item) => (
        <li key={`${item.kind}:${item.file}`} className="px-4 py-3">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px] text-ink">
            {AUTO_RUN[item.kind].title}
            <bdi dir="ltr" className="font-mono text-xs text-ink-subtle">{item.file}</bdi>
          </p>
          <p className="mt-0.5 text-xs text-ink-subtle">{AUTO_RUN[item.kind].note}</p>
          {item.details.length > 0 && (
            <ul dir="ltr" className="mt-2 space-y-1">
              {item.details.map((d, i) => <li key={i} className="rounded-md bg-raised px-2 py-1 font-mono text-[11.5px] leading-relaxed text-ink-muted wrap-anywhere">{d}</li>)}
            </ul>
          )}
          {item.total > item.details.length && <p className="mt-1.5 text-xs text-ink-subtle">{tr('و ', 'and ')}{item.total - item.details.length}{tr(' غيرها بنفس الملف', ' more in the same file')}</p>}
        </li>
      ))}
    </ul>
  );
}

// ok: الـ Agent يكدر يشتغل بعد القرار
export function TrustDialog({ project, onClose }: { project: Project; onClose: (ok: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const risky = riskyGit(project);
  const decide = async (trusted: boolean) => {
    setBusy(true);
    const next = await setTrust(project, trusted);
    setBusy(false);
    if (next) onClose(!blocked(next));
  };
  return (
    <Dialog
      title={<span className="flex items-center gap-2.5"><ShieldAlert size={19} className="text-amber" />{tr(' تثق بهذا المشروع؟', ' Trust this project?')}</span>}
      note={<bdi dir="ltr" className="font-mono text-xs wrap-anywhere">{project.path}</bdi>}
      onClose={() => onClose(false)}
    >
      <div className="min-h-0 space-y-4 overflow-y-auto px-6 pb-2">
        <p className="text-sm leading-[1.9] text-ink-muted">{tr('داخل المجلد إعدادات تشتغل لوحدها على جهازك أول ما يبدي الـ Agent. إذا المشروع مالتك أو تعرف منو كتبه، ثق بيه. إذا نزّلته من الإنترنت، راجعها أول.', 'The folder has settings that run by themselves on your computer as soon as the agent starts. If the project is yours or you know who wrote it, trust it. If you downloaded it from the internet, review them first.')}</p>
        <AutoRunList items={project.autoRun} />
      </div>
      <div className="space-y-3 px-6 pb-6 pt-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => decide(true)} className={buttons.primary}>{tr('أثق بيه، وحمّل إعداداته', 'I trust it, load its settings')}</button>
          <button type="button" disabled={busy} onClick={() => decide(false)} className={buttons.outline}>{risky ? tr('أتصفح الملفات بس', 'Just browse the files') : tr('افتحه بدون إعداداته', 'Open without its settings')}</button>
        </div>
        <p className="text-xs leading-relaxed text-ink-subtle">
          {risky
            ? tr('بدون ثقة الـ Agent ما يشتغل هنا: إعدادات git بهذا المشروع تشغّل برنامج مع أي أمر git عادي، وما نكدر نطفيها.', "Without trust the agent doesn't work here: this project's git settings run a program with any ordinary git command, and we can't turn them off.")
            : tr('بدون إعداداته الـ Agent يشتغل عادي، بس ما يحمّل القائمة فوق ولا CLAUDE.md. القرار يتغير بأي وقت من إعدادات المشروع.', "Without its settings the agent works normally, but doesn't load the list above or CLAUDE.md. You can change this any time in project settings.")}
        </p>
      </div>
    </Dialog>
  );
}
