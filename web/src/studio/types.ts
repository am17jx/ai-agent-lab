// أنواع ردود /api/studio (السيرفر: lib/studio/)

// ---- المشاريع ----
export interface AutoRunItem {
  kind: 'hooks' | 'mcp' | 'permissions' | 'env' | 'programs' | 'skills' | 'git' | 'unreadable';
  file: string;
  details: string[];
  total: number; // العدد الكامل، و details أول كم واحد
}

export interface Project {
  id: string;
  name: string;
  path: string;
  addedAt: string;
  openedAt: string;
  exists: boolean; // المجلد بعده موجود على الجهاز
  stack: string[];
  blank: boolean; // بعده ما بيه شغل: نقترح أفكار تبدي من الصفر
  branch: string | null;
  trusted: boolean | null; // null: المستخدم بعده ما قرر
  needsTrust: boolean;
  autoRun: AutoRunItem[];
  rules: string[];
  settings: ChatSettings | null; // آخر إعدادات استخدمها
  issues: IssueCounts;
}

export interface Suggestion {
  path: string;
  name: string;
  stack: string[];
  chats: number;
  lastActivity: number;
}

export interface Place {
  name: string;
  path: string;
  kind: 'home' | 'desktop' | 'documents' | 'downloads' | 'code' | 'drive';
}

export interface Places {
  places: Place[];
  drives: Place[];
}

export interface ProjectList {
  projects: Project[];
  suggestions: Suggestion[];
}

export interface TeamList {
  teams: TeamSummary[];
  defaults: TeamSettings;
}

export interface FolderListing {
  path: string;
  name: string;
  parent: string | null;
  project: boolean;
  folders: { name: string; path: string; project?: boolean; locked?: boolean }[];
  truncated: boolean;
}

// ---- الملفات ----
export interface DirEntry {
  name: string;
  path: string;
  dir: boolean;
  muted: boolean; // مجلد كبير يتولد لوحده، مثل node_modules
}

export interface DirListing {
  path: string;
  entries: DirEntry[];
  truncated: boolean;
}

export interface FileContent {
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
  kind: 'text' | 'image' | 'binary';
  text?: string;
  truncated?: boolean;
  image?: boolean; // SVG: نص، وينعرض كصورة هم
}

export type ChangeStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict';

export interface ChangedFile {
  path: string;
  status: ChangeStatus;
  from?: string;
  added?: number;
  removed?: number;
  binary?: boolean;
}

export interface Changes {
  repo: boolean;
  untrusted?: boolean;
  branch?: string | null;
  commit?: string;
  ahead?: number;
  behind?: number;
  files: ChangedFile[];
}

// ---- النسخ المعزولة ----
export interface CopyInfo {
  id: string;
  path: string; // مجلد المشروع داخل النسخة
  createdAt: number;
  busy: boolean;
  files: number;
  added: number;
  removed: number;
  undo: number; // عدد ملفات آخر دمج نكدر نرجع عنه
  error?: string;
  owners: { type: 'chat' | 'team'; id: string; title: string }[];
}

// both: الاثنين غيّروا نفس الأسطر. deleted: المستخدم حذفه. changed: المستخدم عدّله والـ Agent حذفه.
// exists: كل واحد سوّى ملف بنفس الاسم. special: رابط أو مشروع داخلي
export type ConflictWhy = 'both' | 'deleted' | 'changed' | 'exists' | 'special';

export interface MergeResult {
  merged: string[];
  combined: string[];
  conflicts: { path: string; why: ConflictWhy }[];
}

// lines: كل سطر يبدي بـ ' ' أو '-' أو '+'. oldStart و newStart فاضيين إذا رقم السطر مو معروف
export interface Hunk {
  oldStart: number | null;
  oldLines: number;
  newStart: number | null;
  newLines: number;
  lines: string[];
}

export interface FileDiff {
  path: string;
  binary: boolean;
  hunks: Hunk[];
  truncated: boolean;
}

// ---- المحادثة ----
export type Mode = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

// السقف: توكن لكل دفعة شغل، أو نسبة من حد الـ 5 ساعات
export interface Budget {
  tokens: number | null;
  limit: number | null;
}

// شنو وصل: used و cap توكن، أو نسبة
export interface OverBudget {
  by: 'tokens' | 'limit';
  cap: number;
  used: number;
  resetsAt?: number | null;
  engine?: 'codex'; // حد Codex، وبدونه حد Claude
}

export interface ChatSettings {
  model: string;
  effort: Effort | null;
  mode: Mode;
  connectors: boolean;
  budget?: Budget | null;
}

export type ChatStatus = 'idle' | 'starting' | 'running' | 'waiting';

export interface ChatSummary {
  id: string;
  projectId: string;
  title: string;
  status: ChatStatus;
  waiting: number;
  error: boolean;
  unread: boolean;
  updatedAt?: number;
  branch?: string | null;
  copy?: string | null; // رقم النسخة المعزولة اللي تشتغل بيها
  check?: CheckId | 'verify' | 'report'; // جلسة فحص أو تقرير: مكانها بقسمها
}

export interface EditView {
  path: string;
  fullPath: string;
  change?: 'create' | 'update' | 'write';
  added?: number;
  removed?: number;
  hunks?: Hunk[];
  truncated?: boolean;
  cell?: string;
}

export interface Question {
  question: string;
  header: string;
  multi: boolean;
  options: { label: string; description: string; preview?: string }[];
}

export type ToolKind =
  | 'read' | 'edit' | 'command' | 'search' | 'web' | 'agent' | 'question' | 'plan' | 'plan_start' | 'skill' | 'background' | 'team' | 'issues' | 'mcp' | 'other';

// وصف الأداة ونتيجتها يختلفون حسب kind (شوف lib/studio/toolView.js)
export interface ToolView {
  path?: string;
  fullPath?: string;
  from?: number;
  limit?: number;
  change?: EditView['change'];
  added?: number;
  removed?: number;
  hunks?: Hunk[];
  truncated?: boolean;
  command?: string;
  clipped?: boolean; // المدخلات طويلة، والمعروض أولها بس
  title?: string;
  background?: boolean;
  shell?: 'bash' | 'powershell';
  mode?: 'files' | 'content';
  pattern?: string;
  glob?: string;
  query?: string;
  url?: string;
  agent?: string;
  prompt?: string;
  questions?: Question[];
  plan?: string;
  name?: string;
  args?: string;
  action?: string;
  input?: unknown;
  server?: string;
  tool?: string;
}

export interface ToolResult {
  lines?: number;
  total?: number;
  from?: number;
  media?: string;
  output?: string;
  truncated?: boolean;
  interrupted?: boolean;
  count?: number;
  unit?: 'files' | 'lines' | 'matches';
  files?: string[];
  text?: string;
  links?: { title: string; url: string }[];
  status?: number;
  tokens?: number;
  tools?: number;
  ms?: number;
  agentId?: string;
  background?: boolean;
  answers?: Record<string, string>;
}

export type ToolStatus = 'preparing' | 'running' | 'done' | 'error' | 'denied' | 'stopped';

interface BaseItem {
  id: string;
  at: number;
  parent?: string; // رقم أداة الـ agent الفرعي اللي هذا العنصر منه
}

export interface UserItem extends BaseItem {
  type: 'user';
  uuid: string;
  text: string;
  images: number;
  queued?: boolean;
  mid?: boolean; // وصلته بنص جولة شغالة
  failed?: boolean;
  local?: boolean; // أمر محلي من التاريخ، وجوابه ما ينحفظ
}

export interface TeamItem extends BaseItem {
  type: 'team';
  uuid: string;
  messages: { from: string; text: string }[];
  queued?: boolean;
  mid?: boolean;
}

export interface TextItem extends BaseItem {
  type: 'text' | 'note';
  text: string;
  streaming?: boolean;
}

export interface ToolItem extends BaseItem {
  type: 'tool';
  name: string;
  kind: ToolKind;
  view: ToolView | null;
  status: ToolStatus;
  hint?: string;
  ms?: number;
  result?: ToolResult;
  error?: string;
  taskId?: string;
  inBackground?: boolean;
  progress?: { tokens?: number; tools?: number; ms?: number; last?: string; summary?: string };
}

export interface NoticeItem extends BaseItem {
  type: 'notice';
  level: 'info' | 'warn' | 'error';
  text: string;
  code?: string;
  files?: string[];
  budget?: OverBudget;
}

export interface CompactItem extends BaseItem {
  type: 'compact';
  auto: boolean;
  before?: number;
  after?: number;
}

export interface TurnItem extends BaseItem {
  type: 'turn';
  ok: boolean;
  stopped: boolean;
  reason?: string;
  error?: string;
  ms?: number;
}

export type Item = UserItem | TeamItem | TextItem | ToolItem | NoticeItem | CompactItem | TurnItem;

export interface RequestCard {
  id: string;
  type: 'permission' | 'question' | 'plan';
  tool: string;
  toolUseId?: string;
  kind: ToolKind;
  view: ToolView;
  from?: string; // agent فرعي
  reason?: string;
  blockedPath?: string;
  careful?: boolean;
  killsByName?: boolean; // أمر يسدّ برامج بالاسم، فيوصل لكل الحاسبة
  always: { rules: string[]; mode?: Mode; directories: string[] } | null;
  at: number;
  member?: { id: string; name: string }; // بالفريق
}

export interface Decision {
  action: 'allow' | 'deny';
  always?: boolean;
  message?: string;
  answers?: Record<string, string>;
  mode?: Mode;
}

export interface AgentTask {
  id: string;
  title: string;
  active: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface Command {
  name: string;
  description: string;
  hint: string;
}

export interface ChatState {
  id: string;
  projectId: string;
  status: ChatStatus;
  title: string;
  settings: ChatSettings;
  requests: RequestCard[];
  tasks: AgentTask[];
  background: { id: string; type: string; title: string }[];
  context: { used: number; max: number; percent: number; parts: { id?: string; name: string; tokens: number }[] } | null;
  commands: Command[] | null;
  servers: { name: string; status: string }[] | null;
  retry: { attempt: number; max: number; until: number; code?: string } | null;
  compacting: boolean;
  error: { code: string; text: string } | null;
  live: boolean;
  model: string | null;
  cost: number;
  usage: TokenUsage | null;
  budgetFrom: number; // شكد كان مصروف لما بدت هاي الدفعة
  items: Item[];
}

// ---- الفريق ----
export interface TeamSettings {
  model: string;
  memberModel: string;
  effort: Effort | null;
  mode: Mode;
  size: number;
  budget?: Budget | null;
}

export type TeamStatus = 'running' | 'paused' | 'stopped' | 'done';
export type MemberStatus = 'waiting' | 'working' | 'error' | 'held' | 'idle';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'blocked';

export interface TeamReason {
  code: 'user' | 'user_stopped' | 'turn_limit' | 'stalled' | 'member_error' | 'restarted' | 'budget' | 'stop_failed';
  member?: string;
  text?: string;
  budget?: OverBudget;
}

export interface TeamSummary {
  id: string;
  projectId: string;
  goal: string;
  status: TeamStatus;
  reason: TeamReason | null;
  createdAt: number;
  updatedAt: number;
  members: number;
  tasks: number;
  done: number;
  working: boolean;
  waiting: number;
  copy?: string | null;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface Member {
  id: string;
  name: string;
  role: string;
  kind?: string; // نوعه من قائمة الموظفين، أو custom
  model?: string; // codex:… يعني يشتغل بـ Codex
  lead: boolean;
  current: string | null;
  error: string | null;
  context: number | null;
  cost: number;
  usage: TokenUsage | null;
  status: MemberStatus;
}

export interface TeamTask {
  id: string;
  title: string;
  details: string;
  owner: string;
  status: TaskStatus;
  dependsOn: string[];
  result: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface TeamLog {
  id: string;
  at: number;
  kind: 'message' | 'task' | 'joined' | 'status' | 'stopped';
  from?: string;
  to?: string;
  text?: string;
  task?: string;
  title?: string;
  status?: TaskStatus | TeamStatus;
  reason?: TeamReason | null;
}

export interface TeamState {
  id: string;
  projectId: string;
  goal: string;
  settings: TeamSettings;
  status: TeamStatus;
  reason: TeamReason | null;
  createdAt: number;
  members: Member[];
  tasks: TeamTask[];
  log: TeamLog[];
  summary: string;
  turns: number;
  turnLimit: number;
  budgetFrom?: number;
  requests: RequestCard[];
  limits?: { id: string; used: number | null; resetsAt: number | null; rise: number }[]; // شكد زادت حدود الاشتراك والفريق يشتغل
}

// ---- الموظفين والفحوصات ----
export interface Role {
  id: string;
  name: string;
  note: string;
}

export type CheckId = 'security' | 'bugs' | 'design' | 'performance' | 'tests' | 'deps' | 'quality';

export type SkillSource = 'project' | 'user' | 'claude' | 'plugin';

export interface Skill {
  id: string;
  source: SkillSource;
  plugin: string | null;
  name: string;
  command: string | null; // تنستدعى بـ /command. null: Claude بس يستخدمها
  description: string;
  hint: string; // شنو ينكتب بعد الأمر
  auto: boolean; // Claude يستخدمها لوحده
  on: boolean; // بهذا المشروع
  switchable: boolean;
  path: string | null; // نسبي، إذا بملفات المشروع
  location: string;
}
export interface SkillDetails extends Skill {
  body: string;
  files: string[];
}
export interface SkillList {
  skills: Skill[];
  loaded: boolean; // مهارات المشروع نفسه تنحمّل: المستخدم وافق على إعداداته
}

export interface Catalog {
  roles: Role[];
  checks: { id: CheckId; name: string; note: string }[];
  reports: { groups: { id: string; name: string }[]; types: ReportType[] };
}

// ---- التقارير ----
export interface ReportType {
  id: string;
  group: string;
  name: string;
  standard: string; // المعيار المعروف اللي يمشي على بنيته. فاضي لنوع كتبه المستخدم
  note: string;
  sections: string[];
  asks: boolean; // يحتاج أوامر، وكل أمر ينتظر موافقة
  custom?: { ask: string }; // كتبه المستخدم
  removed?: boolean; // انحذف، وتقاريره القديمة بعدها موجودة
}

export interface ReportTypeInput {
  name: string;
  note: string;
  ask: string;
  sections: string[];
  shell: boolean;
}

export interface Report {
  id: string; // رقم جلسته
  type: string;
  language: 'ar' | 'en';
  title: string;
  at: number;
  updatedAt: number;
}

export interface ReportDocument extends Report {
  markdown: string;
  fileName: string;
}

export type ReportRun = Omit<CheckRun, 'check'> & { check: 'report'; type: string; language: Report['language'] };

export interface ReportList {
  reports: Report[];
  runs: ReportRun[]; // تنكتب هسه، أو وقفت قبل ما تنحفظ
}

// نوع جاهز، أو موظف يكتبه المستخدم
// موظف مختار: رقم نوع جاهز، أو نفسه بموديل يخصه، أو موظف كتبه المستخدم. بدون model: موديل الموظفين العام
export type StaffPick = string | { id: string; model?: string } | { name: string; role: string; model?: string };

export interface CheckRun {
  id: string; // رقم جلسته
  check: CheckId | 'verify'; // verify: تحقق من تصليح، يشتغل لوحده
  issues?: number[]; // للتحقق: المشاكل اللي يحكم عليها
  verdicts?: { id: number; fixed: boolean; reason: string }[];
  scope: 'all' | 'changes';
  status: 'queued' | 'running' | 'done' | 'stopped' | 'error';
  at: number;
  startedAt: number | null;
  endedAt: number | null;
  found: number; // مشاكل جديدة
  known: number; // كانت بالقائمة من قبل
  summary: string;
  error: string;
  usage: TokenUsage | null;
}

// ---- المشاكل ----
export type IssueKind = 'security' | 'bug' | 'design' | 'performance' | 'tests' | 'deps' | 'quality' | 'runtime';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type IssueStatus = 'open' | 'fixing' | 'verifying' | 'resolved' | 'ignored';

// نتيجة إعادة التحقق بعد التصليح
export interface Verified {
  ok: boolean;
  how: 'run' | 'check'; // انعاد الأمر، أو جلسة قرت الكود
  text: string;
  copy?: string | null; // صار بنسخة معزولة
  run?: string;
  at: number;
}

export interface IssueCounts {
  open: number;
  urgent: number;
}

export interface Issue {
  id: number;
  title: string;
  kind: IssueKind;
  severity: Severity;
  details: string;
  suggestion: string;
  file: string;
  line: number | null;
  source: { type: 'check' | 'run' | 'browser' | 'chat' | 'team' | 'user'; id?: string; by?: string; run?: { command: string; cwd: string } };
  status: IssueStatus;
  reopened?: boolean;
  count: number;
  firstAt: number;
  lastAt: number;
  resolvedAt: number | null;
  note: string; // شلون انحلت
  work: { type: 'chat' | 'team'; id: string } | null;
  checking?: string | null; // رقم جلسة التحقق الشغالة هسه
  verified?: Verified | null;
}

export interface IssueList {
  issues: Issue[];
  counts: IssueCounts;
  options: { verify: boolean };
}

// ---- التشغيل ----
export interface RunCommand {
  id: string;
  name: string;
  command: string;
  cwd: string;
  serves: boolean; // يبقى شغال (سيرفر)، مو أمر يخلص
}

export interface RunInfo {
  id: string;
  projectId: string;
  name: string;
  command: string;
  cwd: string;
  serves: boolean;
  status: 'running' | 'done' | 'failed' | 'stopped';
  code: number | null;
  startedAt: number;
  endedAt: number | null;
  urls: string[];
  issues: number[];
  copy: string | null; // داخل نسخة معزولة
  failures: Failure[]; // أخطاء تشغيل ما ينزل بالمشاكل
}

export interface Failure {
  title: string;
  file: string;
  line: number | null;
}

// الاختبارات داخل نسخة معزولة
export interface CopyTests {
  commands: (Pick<RunCommand, 'id' | 'name' | 'command' | 'cwd'> & { install: boolean })[]; // install: المكتبات تنتصب أول
  env: string[]; // ملفات .env بالمشروع وناقصة بالنسخة
  job: {
    command: string;
    commandId: string;
    status: 'running' | 'done' | 'failed' | 'stopped';
    step: 'install' | 'test';
    run: string | null;
    failures: Failure[];
    error: string;
    startedAt: number;
    endedAt: number | null;
  } | null;
  touchedAt: number; // آخر تغيير بملفات المراجعة
}

// ملاحظة أو مهمة كتبها المستخدم للمشروع، حتى يرجعلها بعدين
export interface ProjectNote {
  id: number;
  kind: 'note' | 'task';
  text: string;
  done: boolean;
  createdAt: number;
  updatedAt: number;
  doneAt: number | null;
}

export interface NoteList {
  notes: ProjectNote[];
  counts: { tasks: number; notes: number }; // tasks: اللي بعدها ما خلصت
}

// ملاحظة على الفرق. line فاضي: على الملف كله
export interface ReviewNote {
  id: string;
  path: string;
  line: number | null;
  removed: boolean;
  code: string;
  text: string;
}

export interface RunLine {
  n: number;
  s: 'out' | 'err';
  t: string;
}

export type RunState = RunInfo & { lines: RunLine[] };

export interface Preview {
  target: string; // عنوان المشروع
  url: string; // نفس الصفحة عن طريقنا، وية التقاط الأخطاء
}

export interface RunList {
  commands: RunCommand[];
  runs: RunInfo[];
  previews: Preview[];
  previewOnly: boolean; // البرنامج بكونتينر: عنوان المشروع الأصلي ما ينفتح من المتصفح، بس المعاينة
}

// ---- الصرف ----
export interface UsageReport {
  days: ({ day: string } & TokenUsage)[];
  total: TokenUsage;
  today: TokenUsage;
  models: ({ model: string } & TokenUsage)[];
  places: ({ place: 'chat' | 'team' | 'check' | 'report' | 'outside' } & TokenUsage)[];
  roles: ({ role: string } & TokenUsage)[];
  sessions: ({ id: string; kind: 'chat' | 'team' | 'check' | 'report' | 'outside'; title: string; at: number } & TokenUsage)[];
  sessionCount: number;
}

// ---- عام ----
export interface Limits {
  status: string;
  resetsAt: number | null;
  windows: { id: string; used: number; resetsAt: number | null }[];
  at: number;
}

export interface ModelInfo {
  value: string;
  name: string;
  description: string;
  resolved: string;
  older: boolean;
  efforts: Effort[];
  auto: boolean;
  engine?: 'codex'; // بدونه: Claude
}

// ربط Codex: off المستخدم ما فعّله، و missing مو منصّب، و login يحتاج تسجيل دخول. main: الموديل اللي ينصح بيه لهذا الحساب
export interface CodexInfo {
  state: 'off' | 'ready' | 'missing' | 'login' | 'error';
  plan: string;
  main: string | null;
  error: string;
}

export interface Info {
  models: ModelInfo[];
  commands: Command[];
  plan: string;
  limits: Limits | null;
  codex?: CodexInfo;
}

export interface AppState {
  chats: ChatSummary[]; // الشغالة أو اللي تنتظر أو اللي خلصت وما انشافت، بكل المشاريع
  teams: TeamSummary[];
  limits: Limits | null;
  codexLimits?: Limits | null;
}

// ---- عمليات قناة التحديث ----
export type ChatOp =
  | { op: 'put'; item: Item }
  | { op: 'append'; id: string; field: 'text'; text: string }
  | { op: 'remove'; id: string }
  | { op: 'reset' }
  | { op: 'state'; state: Partial<ChatState> };

export type RunOp = { op: 'lines'; lines: RunLine[] } | { op: 'state'; state: RunInfo };

export type TeamOp = { op: 'state'; state: Partial<TeamState> };

export type AppOp =
  | { op: 'chat'; chat: ChatSummary }
  | { op: 'chats'; projectId: string }
  | { op: 'files' | 'issues' | 'notes' | 'checks' | 'runs' | 'usage' | 'copies' | 'skills' | 'reports'; projectId: string }
  | { op: 'projects' | 'catalog' | 'info' }
  | { op: 'team'; team: TeamSummary }
  | { op: 'team_removed'; projectId: string; teamId: string }
  | { op: 'limits'; engine?: 'claude' | 'codex'; limits: Limits | null };
