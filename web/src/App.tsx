import { WifiOff } from 'lucide-react';
import { Suspense, lazy, useEffect, useState } from 'react';
import { urls } from './studio/client';
import { Guard } from './studio/Guard';
import { tr } from './studio/lang';
import { useApp, useOnline } from './studio/live';
import { useNews } from './studio/notify';
import { Nucleus, Toaster } from './studio/parts';
import { Projects } from './studio/Projects';
import { useQuery } from './studio/query';
import { formatRoute, useRoute, type Route } from './studio/route';
import type { AppState, Project } from './studio/types';

// شاشة المشروع بيها الـ Markdown وتلوين الكود: تتحمّل لما ينفتح مشروع
const Workspace = lazy(() => import('./studio/Workspace'));

const Loading = () => <div className="flex h-dvh items-center justify-center bg-jet"><Nucleus state="running" size={34} /></div>;

export default function App() {
  const route = useRoute();
  const app = useApp();
  useNews(app);
  useTitle(route, app);
  return (
    <>
      <Guard watch={formatRoute(route)}>
        {route.page === 'project' ? <Suspense fallback={<Loading />}><Workspace route={route} /></Suspense> : <Projects />}
      </Guard>
      <Offline />
      <Toaster />
    </>
  );
}

// عنوان التبويب: اسم المشروع، وقد قرار ينتظر بكل المشاريع
function useTitle(route: Route, app: AppState | null) {
  const { data: project } = useQuery<Project>(route.page === 'project' ? urls.project(route.pid) : null);
  const waiting = app ? [...app.chats, ...app.teams].reduce((n, x) => n + x.waiting, 0) : 0;
  const title = `${waiting ? `(${waiting}) ` : ''}${project ? `${project.name} · ` : ''}Agent Lab`;
  useEffect(() => { document.title = title; }, [title]);
}

// انقطاع لحظة (مثل إعادة تشغيل السيرفر) ما يستاهل تنبيه
function Offline() {
  const online = useOnline();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (online) return setShown(false);
    const timer = setTimeout(() => setShown(true), 2500);
    return () => clearTimeout(timer);
  }, [online]);
  if (!shown) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-3 z-50 mx-auto flex w-fit max-w-[calc(100vw-24px)] animate-rise items-center gap-2.5 rounded-full border border-danger/40 bg-card px-4 py-2 text-[13px] text-danger shadow-2xl">
      <WifiOff size={15} className="shrink-0" />{tr(' السيرفر ما يرد. أول ما يشتغل نرجع نتصل لوحدنا.', " The server isn't responding. We'll reconnect on our own as soon as it's back.")}
    </div>
  );
}
