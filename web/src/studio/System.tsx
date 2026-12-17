// مشاريعك كواكب تدور حول النواة. نفس البطاقات اللي تحتها بس بنظرة وحدة، فالقارئ الصوتي ولوحة المفاتيح يستخدمون البطاقات
import type { CSSProperties } from 'react';
import { AgentBot, type BotState } from '../AgentBot';
import { Astrolabe } from './Astrolabe';
import { activityOf } from './live';
import { ProjectMark } from './Rail';
import { placed } from './rings';
import { formatRoute } from './route';
import type { AppState, Project } from './types';

export function System({ projects, marks, tones, app, className = '' }: {
  projects: Project[]; // الأحدث أول: أقرب للنواة
  marks: Map<string, string>;
  tones: Map<string, string>;
  app: AppState | null;
  className?: string;
}) {
  const all = projects.map((project) => ({ project, activity: activityOf(app, project) }));
  const state: BotState = all.some((x) => x.activity.waiting) ? 'waiting' : all.some((x) => x.activity.running) ? 'thinking' : 'idle';
  return (
    <div aria-hidden className={`system relative aspect-square ${className}`}>
      <Astrolabe className="absolute inset-0 size-full" />
      {placed(all).map(({ ring, items }) => (
        <div key={ring.radius} className="system-ring absolute rounded-full" style={{ inset: `${50 - ring.radius}%`, '--turn': `${ring.seconds}s` } as CSSProperties}>
          {items.map(({ item: { project, activity }, angle }) => (
            <span
              key={project.id}
              className="absolute size-0"
              style={{ left: `${50 + 50 * Math.cos((angle * Math.PI) / 180)}%`, top: `${50 + 50 * Math.sin((angle * Math.PI) / 180)}%` }}
            >
              <a href={formatRoute({ page: 'project', pid: project.id })} tabIndex={-1} className="system-planet group/planet absolute">
                <ProjectMark mark={marks.get(project.id)} tone={tones.get(project.id)} activity={activity} size={44} />
                <bdi className="pointer-events-none absolute left-1/2 top-full z-10 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line-strong bg-panel px-2 py-0.5 text-xs text-ink opacity-0 transition-opacity group-hover/planet:opacity-100">{project.name}</bdi>
              </a>
            </span>
          ))}
        </div>
      ))}
      <AgentBot state={state} size={132} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[47%]" />
    </div>
  );
}
