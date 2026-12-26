// عنوان الصفحة بعد #، فزر الرجوع والتحديث والرابط المحفوظ كلها ترجّع لنفس المكان
import { useMemo, useSyncExternalStore } from 'react';

// أقسام المشروع. item: عنصر واحد منها (مشكلة، أو تشغيل، أو جلسة فحص، أو نسخة معزولة، أو مهارة، أو تقرير)
export const SECTIONS = ['review', 'checks', 'issues', 'notes', 'reports', 'run', 'skills', 'usage'] as const;
export type Section = (typeof SECTIONS)[number];

export type Route =
  | { page: 'projects' }
  | { page: 'project'; pid: string; chat?: string; team?: string; member?: string; section?: Section; item?: string; session?: boolean }; // session: جلسة التقرير بدل نصه. pid بس: نظرة عامة، ومنها تبدي محادثة جديدة

export function parseRoute(hash: string): Route {
  const [page, ...rest] = hash.replace(/^#?\/?/, '').split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  if (page === 'p' && rest[0]) {
    const [pid, kind, id, sub, member] = rest;
    if (kind === 'c' && id) return { page: 'project', pid, chat: id };
    if (kind === 't' && id) return sub === 'm' && member ? { page: 'project', pid, team: id, member } : { page: 'project', pid, team: id };
    const section = SECTIONS.find((s) => s === kind);
    if (section) return id ? { page: 'project', pid, section, item: id, ...(sub === 'session' && { session: true }) } : { page: 'project', pid, section };
    return { page: 'project', pid };
  }
  return { page: 'projects' };
}

// جلسة الفحص مكانها قسم الفحوصات، وجلسة التقرير قسم التقارير، مو قائمة المحادثات
export const chatRoute = (c: { id: string; projectId: string; check?: string }): Route =>
  (c.check ? { page: 'project', pid: c.projectId, section: c.check === 'report' ? 'reports' : 'checks', item: c.id } : { page: 'project', pid: c.projectId, chat: c.id });

export function formatRoute(route: Route): string {
  const path = (...parts: string[]) => `#/${parts.map(encodeURIComponent).join('/')}`;
  switch (route.page) {
    case 'projects':
      return path('projects');
    case 'project':
      if (route.chat) return path('p', route.pid, 'c', route.chat);
      if (route.team) return route.member ? path('p', route.pid, 't', route.team, 'm', route.member) : path('p', route.pid, 't', route.team);
      if (route.section) return route.item ? path('p', route.pid, route.section, route.item, ...(route.session ? ['session'] : [])) : path('p', route.pid, route.section);
      return path('p', route.pid);
  }
}

export function go(route: Route, { replace = false } = {}) {
  const hash = formatRoute(route);
  if (window.location.hash === hash) return;
  if (!replace) {
    window.location.hash = hash;
    return;
  }
  window.history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange')); // replaceState ما يطلق الحدث لوحده
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return useMemo(() => parseRoute(hash), [hash]);
}
