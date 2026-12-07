// أنواع ردود السيرفر (server.js) والطلبات عليه. الطلبات على /api تمر من proxy الـ Vite

export type RunStatus = 'running' | 'waiting_approval' | 'completed' | 'rejected' | 'failed';
export type StepStatus = 'running' | 'succeeded' | 'failed';

// حقل تشغيل من inputs الـ workflow
export interface InputSpec {
  label: string;
  type: 'text' | 'textarea' | 'select';
  required?: boolean;
  options?: string[]; // للـ select
}

export interface WorkflowSummary {
  id: string;
  name: string;
  description: string;
  inputs: Record<string, InputSpec>;
}

// خطوة من تعريف الـ workflow (للرسم بشاشة الـ Workflows)
export interface WorkflowStepDef {
  id: string;
  type?: 'agent' | 'tool' | 'human_approval';
  agent?: string; // ممكن يكون متغير، مثل {{steps.router.agent}}
  tool?: string;
  allowed_agents?: string[];
  next?: string | { then?: string; else?: string };
}

export interface WorkflowDef extends WorkflowSummary {
  steps: WorkflowStepDef[];
}

// Agent بقائمة GET /api/agents: مدخلاته (والاختياري منها required: false) ومخرجاته، والـ workflows اللي تستخدمه
export interface AgentInfo {
  id: string;
  description: string;
  active: boolean; // المعطّل ما يطلع بشاشة البناء
  inputs: { name: string; required: boolean }[];
  outputs: string[];
  workflows: string[]; // أسماء
}

// مستوى الجهد (claude --effort)، نفس EFFORTS بـ lib/configuredAgent.js
export type Effort = 'low' | 'medium' | 'high';

// ملف إعدادات Agent كامل، مثل agents/config/<id>.json
export interface AgentConfig {
  id: string;
  description: string;
  active?: boolean; // ما فيه حذف: بدله false
  model?: string; // مثل opus أو sonnet. بدونه: المودل الافتراضي بإعدادات Claude Code
  effort?: Effort; // بدونه: الجهد الافتراضي بإعدادات Claude Code
  instructions: string;
  prompt: string;
  inputs: Record<string, { required: boolean }>;
  output: Record<string, { type: 'string' | 'boolean'; enum?: string[]; nullable?: boolean }>;
}

export interface RunSummary {
  id: string;
  status: RunStatus;
  startedAt: string;
  workflow: string; // اسم الـ workflow
  preview: string; // أول 80 حرف من أول مدخل
}

export interface Step {
  name: string;
  status: StepStatus;
  input: unknown;
  output: unknown;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  // بس بخطوة الفريق: القائد، والأعضاء (القائد سوّاهم)، وأقصى عدد جولات، والمحادثة لحد هسه
  lead?: string;
  members?: TeamMember[];
  maxTurns?: number;
  files?: { name: string; chars: number }[]; // الملفات اللي استلمها الفريق (المحتوى بـ input)
  skippedFiles?: number; // ملفات نص من GitHub ما انأخذت لأن الحد خلص
  conversation?: TeamMessage[];
  editor?: string; // بس إذا فيه ملفات: بعد done يكتب الملفات اللي تغيّرت (المخرج edits)
}

// ملف تغيّر بشغل الفريق: المحتوى الجديد كامل (بمخرج خطوة الفريق)
export interface TeamEdit {
  name: string;
  content: string;
}

// ملف يرفعه المستخدم للفريق: نص بس
export interface TeamFile {
  name: string;
  content: string;
}

export interface TeamMember {
  id: string;
  role: string;
}

// رسالة بمحادثة الفريق: from يكون القائد أو عضو أو system (ملاحظة من المنصة)، و to ممكن يكون done.
// text ممكن يكون null بسجلات قديمة
export interface TeamMessage {
  from: string;
  to: string;
  text: string | null;
}

export interface Run {
  id: string;
  status: RunStatus;
  workflow: string;
  input: Record<string, unknown>;
  definition?: { inputs?: Record<string, InputSpec>; steps?: WorkflowStepDef[] }; // نسخة التعريف وقت التشغيل
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  steps: Step[];
  // بس لما الحالة waiting_approval: اللي ينتظر قرار (مثل { reply } أو { code, explanation })، وبصمته (لازمة للقرار)
  pendingApproval?: { stepId: string; inputs: Record<string, unknown>; hash: string };
}

export type Decision = 'approve' | 'reject';

const SERVER_DOWN = 'تعذّر الاتصال بالسيرفر. تأكد أن node server.js شغّال.';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error(SERVER_DOWN);
  }
  // السيرفر يرجع JSON دائمًا. إذا كان مطفي، الـ proxy يرجع رد خطأ مو JSON
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new Error(SERVER_DOWN);
  }
  const body = await res.json();
  // errors: قائمة أخطاء تعريف الـ workflow (لما يرجع 400 من POST /api/workflows)
  if (!res.ok) throw Object.assign(new Error(body.error ?? `خطأ من السيرفر (${res.status})`), { errors: body.errors });
  return body as T;
}

export const getJson = <T>(url: string) => request<T>(url);

const sendJson = <T>(method: 'POST' | 'PUT', url: string, body: unknown) =>
  request<T>(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const postJson = <T>(url: string, body: unknown) => sendJson<T>('POST', url, body);

export const createRun = (workflowId: string, inputs: Record<string, string>) =>
  postJson<{ runId: string }>(`/api/workflows/${workflowId}/runs`, { inputs });
// الفريق: الهدف وعدد الأعضاء، وملفات ورابط GitHub اختياريين (السيرفر يقرا الرابط). القائد يسوي الأدوار
export const startTeam = (team: { goal: string; size: number; files: TeamFile[]; github: string }) => postJson<{ runId: string }>('/api/team', team);

// تعريف جديد من شاشة البناء. 400 مع قائمة الأخطاء، أو 409 إذا الـ id موجود
export const createWorkflow = (def: unknown) => postJson<{ id: string }>('/api/workflows', def);
// تعديل بنفس الفحص (والـ id ما يتغير)، وحذف. التنفيذات القديمة ما تتأثر بالحذف
export const updateWorkflow = (id: string, def: unknown) => sendJson<{ id: string }>('PUT', `/api/workflows/${id}`, def);
export const deleteWorkflow = (id: string) => request<{ id: string }>(`/api/workflows/${id}`, { method: 'DELETE' });

// Agent جديد أو تعديل موجود. الخطأ (400 أو 409) رسالته من السيرفر
export const createAgent = (config: AgentConfig) => postJson<{ id: string }>('/api/agents', config);
export const updateAgent = (config: AgentConfig) => sendJson<{ id: string }>('PUT', `/api/agents/${config.id}`, config);

// يشغّل الـ Agent المحفوظ لوحده ويرجع مخرجه. ما ينحفظ بالتنفيذات
export const testAgent = (id: string, inputs: Record<string, string>) =>
  postJson<{ output: Record<string, unknown> }>(`/api/agents/${id}/test`, { inputs });

// hash: البصمة من run.pendingApproval. إذا الرد تغيّر من وقت العرض، السيرفر يرجع 409
export const decideRun = (runId: string, decision: Decision, comment: string, hash: string) =>
  postJson<Run>(`/api/runs/${runId}/decision`, { decision, comment, hash });
