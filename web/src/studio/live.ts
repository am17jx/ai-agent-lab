// الحالة الحية لكل التطبيق: قناة تحديث وحدة، والـ hooks اللي تقرا منها
import { useCallback, useSyncExternalStore } from 'react';
import { BASE, urls } from './client';
import { invalidate, patchData } from './query';
import { applyApp, applyChat, applyRun, applyTeam } from './reduce';
import { Stream, type Message, type Topic } from './stream';
import type { AppOp, AppState, ChatOp, ChatState, ChatSummary, Project, RunOp, RunState, TeamOp, TeamState, TeamSummary } from './types';

export const stream = new Stream(`${BASE}/stream`);
import.meta.hot?.dispose(() => stream.close());

// حساب تغييرات كل النسخ أثقل من باقي الطلبات، والـ Agent يعدّل ملف ورا ملف: نجمع الإشعارات
const copyTimers = new Map<string, ReturnType<typeof setTimeout>>();
function copiesSoon(pid: string) {
  if (copyTimers.has(pid)) return;
  copyTimers.set(pid, setTimeout(() => {
    copyTimers.delete(pid);
    invalidate((key) => key === urls.copies(pid));
  }, 1500));
}

// القوائم المحفوظة (useQuery) تتحدث من إشعارات القناة: حالة محادثة تنكتب بمكانها، والباقي ينطلب من جديد
function signal(op: AppOp) {
  switch (op.op) {
    case 'chat': {
      if (op.chat.check) return; // قائمة الفحوصات والتقارير إلها إشعارها
      const { projectId, id } = op.chat;
      let known = false;
      patchData<ChatSummary[]>(urls.chats(projectId), (list) => list.map((c) => {
        if (c.id !== id) return c;
        known = true;
        return { ...c, ...op.chat, title: op.chat.title || c.title, updatedAt: op.chat.status === 'idle' ? c.updatedAt : Date.now() };
      }));
      if (!known && op.chat.status !== 'idle') invalidate((key) => key === urls.chats(projectId));
      return;
    }
    case 'chats':
      return invalidate((key) => key === urls.chats(op.projectId));
    case 'team': {
      const { projectId, id } = op.team;
      let known = false;
      patchData<{ teams: TeamSummary[] }>(urls.teams(projectId), (data) => ({
        ...data,
        teams: data.teams.map((t) => {
          if (t.id !== id) return t;
          known = true;
          return op.team;
        }),
      }));
      if (!known) invalidate((key) => key === urls.teams(projectId));
      return;
    }
    case 'team_removed':
      return invalidate((key) => key === urls.teams(op.projectId));
    case 'projects':
      return invalidate((key) => key === urls.projects || /^\/projects\/\w+(\/skills)?$/.test(key));
    case 'copies':
      invalidate((key) => key === urls.copies(op.projectId) || key === urls.chats(op.projectId) || key === urls.teams(op.projectId));
      return;
    case 'files':
      copiesSoon(op.projectId);
      return invalidate((key) => key.startsWith(urls.project(op.projectId)) && /\/(dir|file|changes|diff|tests|skills)\b/.test(key));
    case 'issues':
      return invalidate((key) => key === urls.issues(op.projectId));
    case 'notes':
      return invalidate((key) => key === urls.notes(op.projectId));
    case 'checks':
      return invalidate((key) => key === urls.checks(op.projectId) || key === urls.reports(op.projectId)); // كتابة التقرير تمشي بسجل الفحوصات
    case 'info':
      return invalidate((key) => key === urls.info || key === urls.codex);
    case 'catalog':
      return invalidate((key) => key === urls.catalog);
    case 'reports':
      return invalidate((key) => key.startsWith(urls.reports(op.projectId)));
    case 'runs':
      return invalidate((key) => key === urls.run(op.projectId) || (key.startsWith(urls.copies(op.projectId)) && key.endsWith('/tests')));
    case 'skills':
      return invalidate((key) => key.startsWith(urls.skills(op.projectId)));
    case 'usage':
      return invalidate((key) => key.startsWith(`${urls.project(op.projectId)}/usage`));
    default:
  }
}

stream.onMessage = (message: Message, resync: boolean) => {
  if (resync) invalidate(() => true);
  if (message.topic === 'app') for (const op of (message.ops ?? []) as AppOp[]) signal(op);
};

// المستخدم رجع للتبويب: ممكن عدّل الملفات من محرر ثاني
let checkedAt = Date.now();
const recheck = () => {
  if (document.visibilityState !== 'visible' || Date.now() - checkedAt < 4000) return;
  checkedAt = Date.now();
  invalidate((key) => /\/(dir|file|changes|diff|copies|chats|usage|run|skills)\b|^\/projects$/.test(key));
};
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);
}

const NONE: Topic<never> = { state: null, error: null };

function useTopic<S, O>(topic: string | null, reduce: (state: S, ops: O[]) => S): Topic<S> {
  const subscribe = useCallback((listener: () => void) => (topic === null ? () => {} : stream.watch(topic, reduce, listener)), [topic, reduce]);
  return useSyncExternalStore(subscribe, () => (topic === null ? NONE : stream.read<S>(topic)));
}

export const useApp = () => useTopic<AppState, AppOp>('app', applyApp).state;
export const useChat = (pid: string, cid: string | null) => useTopic<ChatState, ChatOp>(cid && `chat:${pid}:${cid}`, applyChat);
export const useTeam = (pid: string, tid: string | null) => useTopic<TeamState, TeamOp>(tid && `team:${pid}:${tid}`, applyTeam);
export const useRun = (pid: string, rid: string) => useTopic<RunState, RunOp>(`run:${pid}:${rid}`, applyRun);
export const useOnline = () => useSyncExternalStore(stream.onOnline, () => stream.online);

// نشاط كل مشروع، للعلامات على أيقونته
export function activityOf(app: AppState | null, project: Project | { id: string }) {
  const chats = app?.chats.filter((c) => c.projectId === project.id) ?? [];
  const teams = app?.teams.filter((t) => t.projectId === project.id) ?? [];
  return {
    waiting: [...chats, ...teams].reduce((n, x) => n + x.waiting, 0),
    running: chats.filter((c) => c.status === 'running' || c.status === 'starting').length + teams.filter((t) => t.working).length,
    unread: chats.filter((c) => c.unread && !c.check).length, // نتيجة الفحص تبين بقسمها,
  };
}
