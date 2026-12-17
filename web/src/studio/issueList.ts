// ترتيب قائمة المشاكل وتصفيتها
import type { Issue, IssueKind, Severity } from './types';

export type StatusFilter = 'open' | 'resolved' | 'ignored';

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export const isOpen = (i: Issue) => i.status === 'open' || i.status === 'fixing' || i.status === 'verifying';
export const isUrgent = (i: Issue) => i.severity === 'critical' || i.severity === 'high';
export const inStatus = (i: Issue, filter: StatusFilter) => (filter === 'open' ? isOpen(i) : i.status === filter);

export const filterOf = (i: Issue): StatusFilter => (isOpen(i) ? 'open' : (i.status as StatusFilter));

// المشكلة المفتوحة بالشاشة بدا تحققها أو خلص، فانتقلت لقائمة ثانية: لوين نروح وياها؟ null يعني نبقى بمكاننا
export function followTo(was: Issue | undefined, now: Issue | undefined, filter: StatusFilter): StatusFilter | null {
  if (!was || !now || was.id !== now.id || was.status === now.status) return null;
  if (was.status !== 'verifying' && now.status !== 'verifying') return null;
  return inStatus(was, filter) && !inStatus(now, filter) ? filterOf(now) : null;
}

// المفتوحة: الأخطر أول، وبعدها الأحدث. الباقي: آخر وحدة انسدت أول
export function issuesOf(list: Issue[], filter: StatusFilter, kind: IssueKind | null): Issue[] {
  return list
    .filter((i) => inStatus(i, filter) && (!kind || i.kind === kind))
    .sort((a, b) => (filter === 'open' ? RANK[a.severity] - RANK[b.severity] || b.lastAt - a.lastAt : (b.resolvedAt ?? b.lastAt) - (a.resolvedAt ?? a.lastAt)));
}

// كل نوع وقد بيه، الأكثر أول
export function kindsOf(list: Issue[], filter: StatusFilter): [IssueKind, number][] {
  const counts = new Map<IssueKind, number>();
  for (const i of list) if (inStatus(i, filter)) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
