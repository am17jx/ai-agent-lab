// الشريط الضيق: كل المشاريع قدامك، وعلى كل واحد علامة إذا يشتغل بيه شي أو ينتظر قرارك
import { Bell, BellOff, Plus } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { urls } from './client';
import { FolderPicker } from './FolderPicker';
import { NOUNS, count } from './format';
import { LANG, setLanguage, tr } from './lang';
import { activityOf, useApp } from './live';
import { LogoMark } from './Logo';
import { projectMarks, projectTones } from './marks';
import { notifyOn, toggleNotify } from './notify';
import { toast } from './parts';
import { useQuery } from './query';
import { formatRoute } from './route';
import type { ProjectList } from './types';
import { UsageButton } from './Usage';

interface Activity {
  waiting: number;
  running: number;
  unread: number;
}

// كوكب المشروع: لونه وحروفه يميزونه، والحلقة معناها هو المفتوح
export function ProjectMark({ mark = '', tone, activity, current = false, size = 40 }: { mark?: string; tone?: string; activity: Activity; current?: boolean; size?: number }) {
  const { waiting, running, unread } = activity;
  return (
    <span
      style={{ width: size, height: size, fontSize: size * 0.29, ...(tone && { '--tone': tone }) } as CSSProperties}
      className={`planet relative flex shrink-0 items-center justify-center rounded-full font-display font-semibold text-white transition-[filter,outline-color] group-hover/mark:brightness-115 ${
        current ? 'outline-2 outline-offset-2 outline-sky' : waiting ? 'outline-2 outline-offset-2 outline-neon-rose' : ''
      }`}
    >
      <bdi>{mark}</bdi>
      {waiting > 0 ? <span className="absolute -end-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-panel bg-neon-rose px-0.5 font-sans text-[10px] font-semibold leading-none text-jet">{waiting}</span>
        : (running > 0 || unread > 0) && <span className={`absolute -end-0.5 -top-0.5 size-2.5 rounded-full border-2 border-panel bg-sky ${running ? 'animate-pulse' : ''}`} />}
    </span>
  );
}

export function activityText({ waiting, running, unread }: Activity): string {
  if (waiting) return tr(`${count(waiting, NOUNS.decision)} ينتظرك`, `${count(waiting, NOUNS.decision)} waiting for you`);
  if (running) return tr('يشتغل هسه', 'Working now');
  return unread ? tr('خلص وما شفته', "Finished, and you haven't looked") : '';
}

const iconLink = 'flex size-10 items-center justify-center rounded-xl text-ink-subtle transition-colors hover:bg-raised hover:text-ink';

function NotifyButton() {
  const [on, setOn] = useState(notifyOn);
  const toggle = async () => {
    const result = await toggleNotify();
    setOn(result === true);
    if (result === 'blocked') toast(tr('المتصفح مانع الإشعارات لهذا الموقع. اسمحلها من إعدادات الموقع يم العنوان.', 'The browser is blocking notifications for this site. Allow them in the site settings next to the address.'));
    else toast(result ? tr('راح يجيك إشعار إذا Agent احتاجك أو خلص وأنت بمكان ثاني', "You'll get a notification if an agent needs you or finishes while you're elsewhere") : tr('الإشعارات انطفت', 'Notifications are off'), 'info');
  };
  return <button type="button" aria-pressed={on} aria-label={tr('الإشعارات', 'Notifications')} title={on ? tr('الإشعارات شغالة', 'Notifications are on') : tr('نبّهني لما يخلص أو يحتاجني', 'Notify me when it finishes or needs me')} onClick={toggle} className={`${iconLink} ${on ? 'text-sky' : ''}`}>{on ? <Bell size={18} /> : <BellOff size={18} />}</button>;
}

// الزر مكتوب باللغة الثانية نفسها، حتى يلكاه اللي ما يقرا لغة الواجهة
export function LanguageButton({ full = false }: { full?: boolean }) {
  const [lang, short, name] = LANG === 'ar' ? (['en', 'EN', 'English'] as const) : (['ar', 'ع', 'العربية'] as const);
  return <button type="button" lang={lang} aria-label={name} title={name} onClick={() => setLanguage(lang)} className={full ? 'flex h-10 items-center rounded-xl px-3 text-[13px] text-ink-muted transition-colors hover:bg-raised hover:text-ink' : `${iconLink} text-[13px] font-semibold`}>{full ? name : short}</button>;
}

export function Rail({ current }: { current: string }) {
  const app = useApp();
  const { data } = useQuery<ProjectList>(urls.projects);
  const [picking, setPicking] = useState(false);
  // الترتيب حسب وقت الإضافة، فمكان كل مشروع ما يتغير تحت يد المستخدم
  const projects = useMemo(() => (data?.projects ?? []).filter((p) => p.exists).sort((a, b) => a.addedAt.localeCompare(b.addedAt)), [data]);
  const marks = useMemo(() => projectMarks(data?.projects ?? []), [data]);
  const tones = useMemo(() => projectTones(data?.projects ?? []), [data]);
  return (
    <nav aria-label={tr('المشاريع المفتوحة', 'Open projects')} className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 border-e border-line bg-panel pb-3 pt-2">
      <a href={formatRoute({ page: 'projects' })} aria-label={tr('كل المشاريع', 'All projects')} title={tr('كل المشاريع', 'All projects')} className={iconLink}><LogoMark size={32} /></a>
      <span aria-hidden className="my-1 h-px w-7 shrink-0 bg-line-strong" />
      <ul className="flex min-h-0 w-full flex-1 flex-col items-center gap-3.5 overflow-y-auto py-1.5 [scrollbar-width:none]">
        {projects.map((p) => {
          const activity = activityOf(app, p);
          const note = activityText(activity);
          return (
            <li key={p.id} className="relative flex w-full justify-center">
              <a href={formatRoute({ page: 'project', pid: p.id })} aria-current={p.id === current ? 'true' : undefined} aria-label={note ? tr(`${p.name}، ${note}`, `${p.name}, ${note}`) : p.name} title={note ? `${p.name} · ${note}` : p.name} className="group/mark rounded-full">
                <ProjectMark mark={marks.get(p.id)} tone={tones.get(p.id)} activity={activity} current={p.id === current} />
              </a>
            </li>
          );
        })}
        <li><button type="button" onClick={() => setPicking(true)} aria-label={tr('افتح مجلد', 'Open a folder')} title={tr('افتح مجلد', 'Open a folder')} className="flex size-10 items-center justify-center rounded-full border border-dashed border-line-bold text-ink-subtle transition-colors hover:border-sky hover:text-sky"><Plus size={17} /></button></li>
      </ul>
      <LanguageButton />
      <NotifyButton />
      <UsageButton />
      {picking && <FolderPicker onClose={() => setPicking(false)} />}
    </nav>
  );
}
