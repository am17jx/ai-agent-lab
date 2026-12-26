// طلبات /api/studio. كل طلب يغيّر شي ينرسل بهيدر خاص، والسيرفر يرفضه بدونه (حماية من المواقع الثانية)
import { LANG, tr } from './lang';
import type { ChatSettings, ChatSummary, CheckId, CheckRun, CodexInfo, Decision, Effort, Info, Issue, IssueKind, Item, MergeResult, Preview, ReviewNote, Project, ProjectNote, Report, ReportRun, ReportTypeInput, RunInfo, Severity, Skill, StaffPick, Suggestion, TeamSettings, TeamSummary } from './types';

export const BASE = '/api/studio';

// code ثابت من السيرفر: الواجهة تقرر حسبه (مثل NEEDS_TRUST)، والنص ينعرض للمستخدم
export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
export const errorCode = (err: unknown) => (err instanceof ApiError ? err.code : '');

export async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      signal,
      headers: { 'x-agent-lab-language': LANG, ...(method !== 'GET' && { 'x-agent-lab': '1' }), ...(body !== undefined && { 'content-type': body instanceof ArrayBuffer ? 'application/octet-stream' : 'application/json' }) },
      body: body === undefined || body instanceof ArrayBuffer ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(tr('السيرفر ما يرد. تأكد إنه شغّال.', "The server isn't responding. Make sure it's running."), 'OFFLINE', 0);
  }
  // السيرفر يرجع JSON دائمًا. غير هيج معناه الـ proxy رد بمكانه، يعني السيرفر مطفي
  if (!res.headers.get('content-type')?.includes('application/json')) throw new ApiError(tr('السيرفر ما يرد. تأكد إنه شغّال.', "The server isn't responding. Make sure it's running."), 'OFFLINE', res.status);
  const json = await res.json();
  if (!res.ok) throw new ApiError(json.error ?? tr(`خطأ من السيرفر (${res.status})`, `Server error (${res.status})`), json.code ?? 'ERROR', res.status);
  return json as T;
}

const q = encodeURIComponent;
const at = (pid: string) => `/projects/${pid}`;
const chatAt = (pid: string, cid: string) => `${at(pid)}/chats/${cid}`;
const inCopy = (copy?: string | null) => (copy ? `&copy=${copy}` : ''); // ملفات نسخة معزولة بدل المشروع
const teamAt = (pid: string, tid: string) => `${at(pid)}/teams/${tid}`;

export interface OutgoingImage {
  type: string;
  data: string; // base64
}

export interface SpeechStatus {
  state: 'missing' | 'installing' | 'ready';
  progress: { step: 'library' | 'model'; loaded: number; total: number } | null;
  error: string | null;
  slow: boolean; // يشتغل على المعالج، مو كرت الشاشة
}

// المسارات اللي تنقرا بس (useQuery يستخدمها)
export const urls = {
  info: '/info',
  codex: '/codex',
  projects: '/projects',
  catalog: '/catalog',
  places: '/places',
  folder: (path: string) => `/folders?path=${q(path)}`,
  project: at,
  dir: (pid: string, path: string, copy?: string | null) => `${at(pid)}/dir?path=${q(path)}${inCopy(copy)}`,
  file: (pid: string, path: string, copy?: string | null) => `${at(pid)}/file?path=${q(path)}${inCopy(copy)}`,
  image: (pid: string, path: string, version = '', copy?: string | null) => `${BASE}${at(pid)}/image?path=${q(path)}&v=${version}${inCopy(copy)}`,
  changes: (pid: string, copy?: string | null) => `${at(pid)}/changes${copy ? `?copy=${copy}` : ''}`,
  diff: (pid: string, path: string, copy?: string | null) => `${at(pid)}/diff?path=${q(path)}${inCopy(copy)}`,
  copies: (pid: string) => `${at(pid)}/copies`,
  copyTests: (pid: string, copy: string) => `${at(pid)}/copies/${copy}/tests`,
  teamEdits: (pid: string, tid: string) => `${teamAt(pid, tid)}/edits`,
  chats: (pid: string) => `${at(pid)}/chats`,
  teams: (pid: string) => `${at(pid)}/teams`,
  issues: (pid: string) => `${at(pid)}/issues`,
  notes: (pid: string) => `${at(pid)}/notes`,
  checks: (pid: string) => `${at(pid)}/checks`,
  reports: (pid: string) => `${at(pid)}/reports`,
  report: (pid: string, id: string) => `${at(pid)}/reports/${id}`,
  run: (pid: string) => `${at(pid)}/run`,
  skills: (pid: string) => `${at(pid)}/skills`,
  skill: (pid: string, id: string) => `${at(pid)}/skills/${q(id)}`,
  usage: (pid: string, days: number) => `${at(pid)}/usage?days=${days}`,
  agent: (pid: string, cid: string, agentId: string) => `${chatAt(pid, cid)}/agents/${agentId}`,
  sentImage: (pid: string, cid: string, uuid: string, index: number) => `${BASE}${chatAt(pid, cid)}/images/${uuid}/${index}`,
};

export const api = {
  info: (fresh = false) => call<Info>('GET', `/info${fresh ? '?fresh=1' : ''}`),

  // تشغيله من جديد يعيد فحص Codex
  setCodex: (on: boolean) => call<CodexInfo>('PUT', urls.codex, { on }),

  projects: () => call<{ projects: Project[]; suggestions: Suggestion[] }>('GET', '/projects'),
  openProject: (path: string) => call<Project>('POST', '/projects', { path }),
  updateProject: (pid: string, changes: { name?: string; trusted?: boolean }) => call<Project>('PATCH', at(pid), changes),
  setRules: (pid: string, rules: string[]) => call<Project>('PUT', `${at(pid)}/rules`, { rules }),
  removeProject: (pid: string) => call('DELETE', at(pid)),

  createFolder: (parent: string, name: string) => call<{ path: string; name: string }>('POST', '/folders', { parent, name }),

  speech: () => call<SpeechStatus>('GET', '/speech'),
  installSpeech: () => call<SpeechStatus>('POST', '/speech/install'),
  warmSpeech: () => call('POST', '/speech/warm'),
  transcribe: (audio: ArrayBuffer, language: 'ar' | 'en', signal?: AbortSignal) => call<{ text: string }>('POST', `/speech?language=${language}`, audio, signal),

  search: (pid: string, query: string, signal?: AbortSignal, copy?: string | null) => call<string[]>('GET', `${at(pid)}/search?q=${q(query)}${inCopy(copy)}`, undefined, signal),

  commit: (pid: string, paths: string[], message: string) => call<{ commit: string; files: number }>('POST', `${at(pid)}/commit`, { paths, message }),
  // force: ملفات متعارضة يوافق المستخدم تنوخذ من النسخة
  mergeCopy: (pid: string, id: string, paths: string[], force: string[] = []) => call<MergeResult>('POST', `${urls.copies(pid)}/${id}/merge`, { paths, force }),
  undoMerge: (pid: string, id: string) => call<{ files: string[] }>('POST', `${urls.copies(pid)}/${id}/undo`),
  discardCopy: (pid: string, id: string, paths: string[]) => call<{ files: string[] }>('POST', `${urls.copies(pid)}/${id}/discard`, { paths }),
  testCopy: (pid: string, id: string, command: string, env: boolean) => call('POST', urls.copyTests(pid, id), { id: command, env }),
  // run: تشغيل فشل بالنسخة، مخرجاته تروح وية الملاحظات
  sendNotes: (pid: string, id: string, notes: ReviewNote[], run?: string) => call<{ type: 'chat' | 'team'; id: string }>('POST', `${urls.copies(pid)}/${id}/notes`, { notes: notes.map(({ path, line, removed, code, text }) => ({ path, line, removed, code, text })), run }),
  // الواجهة تسأل المستخدم أول وتقوله شنو يضيع
  removeCopy: (pid: string, id: string) => call<{ id: string }>('DELETE', `${urls.copies(pid)}/${id}?force=1`),

  chats: (pid: string) => call<ChatSummary[]>('GET', urls.chats(pid)),
  createChat: (pid: string, settings?: Partial<ChatSettings>, isolated = false) => call<{ id: string; settings: ChatSettings }>('POST', urls.chats(pid), { settings, isolated }),
  updateChat: (pid: string, cid: string, changes: { title?: string; settings?: Partial<ChatSettings> }) => call<{ settings: ChatSettings }>('PATCH', chatAt(pid, cid), changes),
  removeChat: (pid: string, cid: string) => call('DELETE', chatAt(pid, cid)),
  send: (pid: string, cid: string, message: { text: string; images: OutgoingImage[] }) => call<{ uuid: string }>('POST', `${chatAt(pid, cid)}/messages`, message),
  warm: (pid: string, cid: string) => call('POST', `${chatAt(pid, cid)}/warm`),
  stop: (pid: string, cid: string) => call('POST', `${chatAt(pid, cid)}/stop`),
  decide: (pid: string, cid: string, rid: string, decision: Decision) => call('POST', `${chatAt(pid, cid)}/requests/${rid}`, decision),
  rewind: (pid: string, cid: string, uuid: string, dryRun: boolean) => call<{ files: string[] }>('POST', `${chatAt(pid, cid)}/rewind`, { uuid, dryRun }),
  // before: رسالة المستخدم اللي توقف النسخة قبلها. id فاضي: هي أول رسالة، وما في شي ينسخ
  fork: (pid: string, cid: string, before?: string) => call<{ id: string | null }>('POST', `${chatAt(pid, cid)}/fork`, { before }),
  stopBackground: (pid: string, cid: string, taskId: string) => call('POST', `${chatAt(pid, cid)}/background/${taskId}/stop`),
  agentItems: (pid: string, cid: string, agentId: string) => call<{ items: Item[] }>('GET', urls.agent(pid, cid, agentId)),

  teams: (pid: string) => call<{ teams: TeamSummary[]; defaults: TeamSettings }>('GET', urls.teams(pid)),
  // staff: موظفين اختارهم المستخدم، أو auto والقائد يختار
  createTeam: (pid: string, goal: string, settings: TeamSettings, staff: StaffPick[] | 'auto' = 'auto', isolated = false) => call<{ id: string }>('POST', urls.teams(pid), { goal, settings, staff, isolated }),
  updateTeam: (pid: string, tid: string, settings: Partial<TeamSettings>) => call('PATCH', teamAt(pid, tid), { settings }),
  removeTeam: (pid: string, tid: string) => call('DELETE', teamAt(pid, tid)),
  stopTeam: (pid: string, tid: string) => call('POST', `${teamAt(pid, tid)}/stop`),
  resumeTeam: (pid: string, tid: string) => call('POST', `${teamAt(pid, tid)}/resume`),
  sendToMember: (pid: string, tid: string, mid: string, message: { text: string; images: OutgoingImage[] }) => call('POST', `${teamAt(pid, tid)}/members/${mid}/messages`, message),
  stopMember: (pid: string, tid: string, mid: string) => call('POST', `${teamAt(pid, tid)}/members/${mid}/stop`),
  decideMember: (pid: string, tid: string, mid: string, rid: string, decision: Decision) => call('POST', `${teamAt(pid, tid)}/members/${mid}/requests/${rid}`, decision),

  addIssue: (pid: string, issue: { title: string; details: string; kind: IssueKind; severity: Severity }) => call<Issue>('POST', urls.issues(pid), issue),
  updateIssue: (pid: string, id: number, changes: Partial<Pick<Issue, 'status' | 'severity' | 'note'>>) => call<Issue>('PATCH', `${urls.issues(pid)}/${id}`, changes),
  verifyIssue: (pid: string, id: number) => call<Issue>('POST', `${urls.issues(pid)}/${id}/verify`),
  setVerify: (pid: string, verify: boolean) => call('PUT', `${urls.issues(pid)}/options`, { verify }),
  addNote: (pid: string, note: Pick<ProjectNote, 'kind' | 'text'>) => call<ProjectNote>('POST', urls.notes(pid), note),
  updateNote: (pid: string, id: number, changes: Partial<Pick<ProjectNote, 'text' | 'done'>>) => call<ProjectNote>('PATCH', `${urls.notes(pid)}/${id}`, changes),
  deleteNote: (pid: string, id: number) => call('DELETE', `${urls.notes(pid)}/${id}`),
  removeIssue: (pid: string, id: number) => call('DELETE', `${urls.issues(pid)}/${id}`),
  fixIssues: (pid: string, ids: number[], how: 'chat' | 'team', settings: Partial<TeamSettings>, isolated: boolean) => call<{ type: 'chat' | 'team'; id: string }>('POST', `${urls.issues(pid)}/fix`, { ids, how, settings, isolated }),

  startChecks: (pid: string, input: { checks: CheckId[]; scope: CheckRun['scope']; model: string; effort: Effort | null }) => call<{ runs: CheckRun[] }>('POST', urls.checks(pid), input),
  stopCheck: (pid: string, id: string) => call('POST', `${urls.checks(pid)}/${id}/stop`),

  saveReportType: (id: string | null, type: ReportTypeInput) => call<{ id: string }>(id ? 'PUT' : 'POST', `/report-types${id ? `/${id}` : ''}`, type),
  removeReportType: (id: string) => call('DELETE', `/report-types/${id}`),
  startReport: (pid: string, input: { type: string; language: Report['language']; focus: string; model: string; effort: Effort | null }) => call<ReportRun>('POST', urls.reports(pid), input),
  exportReport: (pid: string, id: string) => call<{ path: string }>('POST', `${urls.report(pid, id)}/export`),
  removeReport: (pid: string, id: string) => call('DELETE', urls.report(pid, id)),

  createSkill: (pid: string, skill: { name: string; description: string; body: string; scope: 'project' | 'user' }) => call<Skill>('POST', urls.skills(pid), skill),
  setSkill: (pid: string, id: string, on: boolean) => call<Skill>('PATCH', urls.skill(pid, id), { on }),

  startRun: (pid: string, input: { id: string } | { command: string; cwd?: string }) => call<RunInfo>('POST', urls.run(pid), input),
  stopRun: (pid: string, id: string) => call('POST', `${urls.run(pid)}/${id}/stop`),
  startPreview: (pid: string, url: string) => call<Preview>('POST', `${at(pid)}/previews`, { url }),
  stopPreview: (pid: string, url: string) => call('POST', `${at(pid)}/previews/stop`, { url }),
};
