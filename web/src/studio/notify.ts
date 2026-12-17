// إشعار من المتصفح لما Agent يحتاج قرار أو يخلص، والمستخدم بتبويب أو برنامج ثاني
import { useEffect, useRef } from 'react';
import { DIR, LANG, tr } from './lang';
import { chatRoute, go, type Route } from './route';
import { readStored, writeStored } from './storage';
import type { AppState, ChatSummary, TeamSummary } from './types';

export interface News {
  id: string;
  title: string;
  body: string;
  route: Route;
}

const toTeam = (t: TeamSummary): Route => ({ page: 'project', pid: t.projectId, team: t.id });

function chatNews(old: ChatSummary | undefined, c: ChatSummary): string {
  if (c.waiting > (old?.waiting ?? 0)) return tr('ينتظر قرارك', 'Waiting for your decision');
  if (!old || old.status === 'idle' || c.status !== 'idle') return '';
  return c.error ? tr('وقف بخطأ', 'Stopped with an error') : tr('خلص', 'Finished');
}

function teamNews(old: TeamSummary | undefined, t: TeamSummary): string {
  if (t.waiting > (old?.waiting ?? 0)) return tr('الفريق ينتظر قرارك', 'The team is waiting for your decision');
  if (old?.status !== 'running') return '';
  if (t.status === 'done') return tr('الفريق خلص', 'The team finished');
  if (t.status === 'paused') return t.reason?.code === 'member_error' ? tr('الفريق وقف بخطأ', 'The team stopped with an error') : tr('الفريق متوقف وينتظرك', 'The team is paused and waiting for you');
  return ''; // بعده يشتغل، أو المستخدم أوقفه بنفسه
}

// شنو صار بين حالتين ويستاهل إشعار. جلسة اختفت بدون خبر (السيرفر انطفى، أو انحذفت) ما نعرف شصار بيها، فما نكول خلصت
export function newsBetween(before: AppState, after: AppState): News[] {
  const news: News[] = [];
  const add = (id: string, title: string, body: string, route: Route) => title && news.push({ id, title, body: body || tr('بدون عنوان', 'Untitled'), route });
  for (const c of after.chats) add(c.id, chatNews(before.chats.find((x) => x.id === c.id), c), c.title, chatRoute(c));
  for (const t of after.teams) add(t.id, teamNews(before.teams.find((x) => x.id === t.id), t), t.goal, toTeam(t));
  return news;
}

const KEY = 'notify';
export const canNotify = typeof Notification !== 'undefined';
export const notifyOn = () => canNotify && Notification.permission === 'granted' && readStored<boolean>(KEY, false);

// يرجع الحالة بعد الضغط، و 'blocked' إذا المتصفح مانعها
export async function toggleNotify(): Promise<boolean | 'blocked'> {
  if (notifyOn()) {
    writeStored(KEY, false);
    return false;
  }
  if (!canNotify || (await Notification.requestPermission()) !== 'granted') return 'blocked';
  writeStored(KEY, true);
  return true;
}

export function useNews(app: AppState | null) {
  const before = useRef(app);
  useEffect(() => {
    const last = before.current;
    before.current = app;
    if (!app || !last || app === last || document.hasFocus() || !notifyOn()) return;
    for (const item of newsBetween(last, app)) {
      const shown = new Notification(item.title, { body: item.body, tag: item.id, icon: '/icon.svg', dir: DIR, lang: LANG });
      shown.onclick = () => {
        window.focus();
        go(item.route);
        shown.close();
      };
    }
  }, [app]);
}
