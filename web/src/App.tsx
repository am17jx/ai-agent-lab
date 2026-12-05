import { useState } from 'react';
import type { RunSummary, WorkflowSummary } from './api';
import { loadedOnce, usePolling } from './usePolling';
import { ErrorMessage, choice } from './ui';
import Home from './Home';
import Workflows from './Workflows';
import NewRun from './NewRun';
import Team from './Team';
import RunList from './RunList';
import Approvals from './Approvals';
import RunDetails from './RunDetails';
import WorkflowBuilder from './WorkflowBuilder';
import WorkflowEdit from './WorkflowEdit';
import Agents from './Agents';
import AgentForm from './AgentForm';
import ShaderBackground from './ShaderBackground';

export type Screen = 'home' | 'agents' | 'agent' | 'workflows' | 'builder' | 'team' | 'run' | 'runs' | 'approvals';

// شاشات فرعية: البناء جزء من الـ Workflows، ونموذج الـ Agent جزء من الـ Agents
const PARENT: Partial<Record<Screen, Screen>> = { builder: 'workflows', agent: 'agents' };

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'home', label: 'الرئيسية' },
  { screen: 'agents', label: 'الـ Agents' },
  { screen: 'workflows', label: 'الـ Workflows' },
  { screen: 'team', label: 'الفريق' },
  { screen: 'run', label: 'تشغيل جديد' },
  { screen: 'runs', label: 'التنفيذات' },
  { screen: 'approvals', label: 'الموافقات' },
];

// شاشات بدون router: القائمة الجانبية تختار الشاشة، وفتح تنفيذ يعرض تفاصيله مكانها
export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [selectedWorkflow, setSelectedWorkflow] = useState<string | null>(null); // بشاشة التشغيل
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null); // بنموذج الـ Agent: null يعني جديد
  const [workflowId, setWorkflowId] = useState<string | null>(null); // بشاشة البناء: null يعني جديد

  // التنفيذات تتحدث كل 3 ثواني، وتستخدمها الرئيسية والقائمة والموافقات وعدّاد القائمة الجانبية
  const runs = usePolling<RunSummary[]>('/api/runs');
  const workflows = usePolling<WorkflowSummary[]>('/api/workflows', loadedOnce);
  const pending = runs.data?.filter((r) => r.status === 'waiting_approval').length ?? 0;
  const offline = runs.error !== null;

  function go(next: Screen) {
    setScreen(next);
    setOpenRunId(null);
  }

  function startRun(workflowId: string) {
    setSelectedWorkflow(workflowId);
    go('run');
  }

  function openBuilder(id: string | null) {
    setWorkflowId(id);
    go('builder');
  }

  function openAgent(id: string | null) {
    setAgentId(id);
    go('agent');
  }

  function workflowSaved() {
    workflows.reload(); // الجديد يطلع بالقائمة
    go('workflows');
  }

  function created(runId: string) {
    runs.reload();
    setOpenRunId(runId); // التنفيذ الجديد يفتح مباشرة، حتى تبين خطواته وهي تشتغل
  }

  return (
    <div className="min-h-screen md:flex">
      <ShaderBackground />
      <nav
        aria-label="القائمة الرئيسية"
        className="flex flex-col gap-4 border-b border-line bg-panel p-4 md:sticky md:top-0 md:h-screen md:w-[260px] md:shrink-0 md:gap-7 md:border-b-0 md:border-l md:px-[18px] md:py-7"
      >
        <Logo />
        {/* relative: نص القارئ الصوتي (sr-only) يبقى داخل القائمة اللي تتمرر على الموبايل، وما يوسّع الصفحة */}
        <ul className="relative flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {NAV.map((item) => {
            const active = item.screen === (PARENT[screen] ?? screen);
            return (
              <li key={item.screen} className="shrink-0">
                <button
                  onClick={() => go(item.screen)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-3 ${choice(active)}`}
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden className={`size-[7px] rounded-full ${active ? 'bg-sky' : 'bg-line-bold'}`} />
                    {item.label}
                  </span>
                  {item.screen === 'approvals' && pending > 0 && (
                    <span className="min-w-5 rounded-full bg-neon-rose px-[7px] py-px text-center text-xs font-semibold text-jet">
                      {pending}
                      <span className="sr-only"> بانتظار موافقة</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-auto hidden rounded-[14px] border border-line bg-card p-3.5 text-xs leading-[1.7] text-ink-subtle md:block">
          كل نتيجة workflow تنتظر موافقة إنسان قبل ما تنعتمد. والكود اللي يكتبه الـ Agent يُعرض بس، وما يتنفّذ.
        </p>
      </nav>

      <main className="min-w-0 flex-1 px-[clamp(18px,4vw,48px)] pb-14 pt-8">
        {/* كل الشاشات بنفس العرض والمسافات */}
        {openRunId ? (
          <div key={openRunId} className="max-w-[1080px] animate-screen space-y-5">
            <RunDetails runId={openRunId} onBack={() => setOpenRunId(null)} />
          </div>
        ) : (
          <div key={screen} className="max-w-[1080px] animate-screen space-y-5">
            {runs.error && <ErrorMessage message={runs.error} />}
            {screen === 'home' && (
              <Home runs={runs.data} workflows={workflows.data} offline={offline} onGo={go} onOpen={setOpenRunId} />
            )}
            {screen === 'agents' && <Agents onOpen={openAgent} onNew={() => openAgent(null)} />}
            {screen === 'agent' && <AgentForm agentId={agentId} onBack={() => go('agents')} onSaved={() => go('agents')} />}
            {screen === 'workflows' && (
              <Workflows
                workflows={workflows.data}
                offline={offline}
                onRun={startRun}
                onNew={() => openBuilder(null)}
                onEdit={openBuilder}
                onDeleted={workflows.reload}
              />
            )}
            {screen === 'builder' &&
              (workflowId ? (
                <WorkflowEdit workflowId={workflowId} onBack={() => go('workflows')} onSaved={workflowSaved} />
              ) : (
                <WorkflowBuilder onBack={() => go('workflows')} onSaved={workflowSaved} />
              ))}
            {screen === 'team' && <Team onCreated={created} />}
            {screen === 'run' && (
              <NewRun
                workflows={workflows.data}
                offline={offline}
                selectedId={selectedWorkflow}
                onSelect={setSelectedWorkflow}
                onCreated={created}
              />
            )}
            {screen === 'runs' && <RunList runs={runs.data} offline={offline} onOpen={setOpenRunId} />}
            {screen === 'approvals' && <Approvals runs={runs.data} offline={offline} onOpen={setOpenRunId} />}
          </div>
        )}
      </main>
    </div>
  );
}

// شعار ثابت صغير: النواة بدون حركة
function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="34" height="34" viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <radialGradient id="logo-core" cx="38%" cy="32%" r="75%">
            <stop offset="0%" stopColor="#7FD4F2" />
            <stop offset="55%" stopColor="#007BA7" />
            <stop offset="100%" stopColor="#062634" />
          </radialGradient>
        </defs>
        <ellipse cx="60" cy="56" rx="50" ry="13" transform="rotate(-18 60 56)" fill="none" stroke="#3FB6E0" strokeWidth="3" strokeDasharray="10 6" />
        <circle cx="60" cy="56" r="28" fill="url(#logo-core)" />
        <rect x="38" y="50" width="44" height="16" rx="8" fill="#0A0A0A" opacity=".85" />
        <line x1="52" y1="58" x2="68" y2="58" stroke="#3FB6E0" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <div>
        <p dir="ltr" className="text-right font-display text-[15px] font-semibold tracking-[.06em]">
          AGENT <span className="text-neon-rose">LAB</span>
        </p>
        <p className="text-xs text-ink-subtle">منصة الـ Agents</p>
      </div>
    </div>
  );
}
