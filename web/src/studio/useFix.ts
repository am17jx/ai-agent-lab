// تصليح مشاكل من القائمة: تبدي محادثة أو فريق بيهن التفاصيل جاهزة، ونروح إلها
import { useCallback, useState } from 'react';
import { api, urls } from './client';
import { useIsolation } from './Isolation';
import { invalidate } from './query';
import { go } from './route';
import { readStored } from './storage';
import type { Project, TeamSettings } from './types';
import { useTrusted } from './useTrusted';

export const MAX_FIX = 30; // مثل السيرفر

export function useFix(project: Project) {
  const pid = project.id;
  const trusted = useTrusted(project);
  const [busy, setBusy] = useState(false);
  const isolated = useIsolation(pid).on;
  const fix = useCallback(async (ids: number[], how: 'chat' | 'team' = 'chat') => {
    setBusy(true);
    const last = how === 'team' ? readStored<Partial<TeamSettings>>('team', {}) : {};
    const made = await trusted(() => api.fixIssues(pid, ids, how, { ...last, mode: 'acceptEdits' }, isolated));
    setBusy(false);
    if (!made) return;
    invalidate((key) => key === urls.teams(pid) || key === urls.chats(pid));
    go(made.type === 'team' ? { page: 'project', pid, team: made.id } : { page: 'project', pid, chat: made.id });
  }, [pid, trusted, isolated]);
  return { fix, busy };
}
