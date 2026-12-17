// كل استخدام أداة ← سطر واحد: فعل، وعلى شنو، وشنو طلع. مثل: «عدّل  src/app.ts  +4 −2»
import { NOUNS, bytes, count, duration, tokens } from './format';
import { tr } from './lang';
import { isInProject, shortCommand } from './paths';
import { RETRY, personName } from './text';
import type { ChatState, RequestCard, ToolItem, ToolKind, ToolView } from './types';

export interface ToolLine {
  verb: string;
  target: string;
  code: boolean; // الهدف مسار أو كود: خط monospace ومن اليسار
  path?: string; // ملف بالمشروع ينفتح بالضغط
  detail: string;
}

// [وهو يشتغل، بعد ما خلص]
const VERBS: Record<ToolKind, [string, string]> = {
  read: [tr('يقرا', 'Reading'), tr('قرا', 'Read')],
  edit: [tr('يعدّل', 'Editing'), tr('عدّل', 'Edited')],
  command: [tr('يشغّل', 'Running'), tr('شغّل', 'Ran')],
  search: [tr('يبحث عن', 'Searching for'), tr('بحث عن', 'Searched for')],
  web: [tr('يبحث بالويب عن', 'Searching the web for'), tr('بحث بالويب عن', 'Searched the web for')],
  agent: [tr('كلّف agent فرعي', 'Gave a subagent'), tr('كلّف agent فرعي', 'Gave a subagent')],
  question: [tr('يسألك', 'Asking you'), tr('سألك', 'Asked you')],
  plan: [tr('يعرض خطة', 'Presenting a plan'), tr('عرض خطة', 'Presented a plan')],
  plan_start: [tr('يبدي التخطيط', 'Starting to plan'), tr('بدا يخطط', 'Started planning')],
  skill: [tr('يستخدم مهارة', 'Using skill'), tr('استخدم مهارة', 'Used skill')],
  background: [tr('يتابع شغل بالخلفية', 'Following background work'), tr('تابع شغل بالخلفية', 'Followed background work')],
  team: [tr('يستخدم لوحة الفريق', 'Using the team board'), tr('استخدم لوحة الفريق', 'Used the team board')],
  issues: [tr('يراجع المشاكل', 'Reviewing issues'), tr('راجع المشاكل', 'Reviewed issues')],
  mcp: [tr('يستخدم', 'Using'), tr('استخدم', 'Used')],
  other: [tr('يستخدم', 'Using'), tr('استخدم', 'Used')],
};

const shortUrl = (url: string) => {
  try {
    const { host, pathname } = new URL(url);
    return `${host.replace(/^www\./, '')}${pathname === '/' ? '' : pathname}`;
  } catch {
    return url;
  }
};

const changeCount = ({ added, removed }: ToolView) => [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ');

// أدوات الفريق: الفعل نفسه يقول شنو صار، والمدخلات بيها منو وشنو
function teamLine(view: ToolView): Pick<ToolLine, 'verb' | 'target'> {
  const i = (view.input ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (view.action) {
    case 'list_board':
      return { verb: tr('راجع لوحة الفريق', 'Checked the team board'), target: '' };
    case 'send_message':
      return { verb: tr(`كتب إلى ${personName(str(i.to))}`, `Wrote to ${personName(str(i.to))}`), target: str(i.message).split('\n')[0] };
    case 'update_task':
      return { verb: i.status === 'completed' ? tr('خلّص المهمة', 'Finished task') : i.status === 'blocked' ? tr('علّق المهمة', 'Put task on hold') : tr('رجّع المهمة', 'Returned task'), target: [str(i.task_id), str(i.result).split('\n')[0]].filter(Boolean).join(' — ') };
    case 'add_member':
      return { verb: tr('ضاف للفريق', 'Added to the team'), target: [str(i.name), str(i.role)].filter(Boolean).join(' — ') };
    case 'add_tasks': {
      const list = Array.isArray(i.tasks) ? (i.tasks as Record<string, unknown>[]) : [];
      return { verb: tr(`وزّع ${count(list.length, NOUNS.task)}`, `Assigned ${count(list.length, NOUNS.task)}`), target: list.map((t) => str(t.title)).filter(Boolean).join(tr('، ', ', ')) };
    }
    case 'assign_task':
      return { verb: tr(`سلّم المهمة ${str(i.task_id)} إلى`, `Handed task ${str(i.task_id)} to`), target: personName(str(i.owner)) };
    case 'stop_member':
      return { verb: tr('وقّف', 'Stopped'), target: str(i.name) };
    case 'finish_team':
      return { verb: tr('أنهى شغل الفريق', "Ended the team's work"), target: '' };
    default:
      return { verb: tr('استخدم لوحة الفريق', 'Used the team board'), target: view.action ?? '' };
  }
}

function issuesLine(view: ToolView): Pick<ToolLine, 'verb' | 'target'> {
  const { id, title, note } = (view.input ?? {}) as { id?: number; title?: string; note?: string };
  if (view.action === 'report_issue') return { verb: tr('سجّل مشكلة', 'Reported an issue'), target: title ?? '' };
  if (view.action === 'resolve_issue') return { verb: tr(`سدّ المشكلة ${id ?? ''}`, `Closed issue ${id ?? ''}`), target: note ?? '' };
  return { verb: tr('راجع قائمة المشاكل', 'Checked the issues list'), target: '' };
}

const BACKGROUND: Record<string, string> = {
  TaskStop: tr('وقّف شغل بالخلفية', 'Stopped background work'), KillShell: tr('وقّف شغل بالخلفية', 'Stopped background work'), TaskOutput: tr('شاف نتيجة شغل بالخلفية', 'Looked at background output'), BashOutput: tr('شاف نتيجة شغل بالخلفية', 'Looked at background output'), Monitor: tr('يراقب', 'Watching'),
};

function detailOf({ kind, view, result, ms }: ToolItem): string {
  const r = result ?? {};
  const v = view ?? {};
  switch (kind) {
    case 'read':
      return r.media ? tr('صورة', 'image') : r.lines ? count(r.lines, NOUNS.line) : '';
    case 'edit':
      return changeCount(v);
    case 'command':
      return ms && ms >= 1000 ? duration(ms) : '';
    case 'search':
      return r.count === undefined ? '' : r.count === 0 ? tr('ما لقى شي', 'found nothing') : count(r.count, r.unit === 'files' ? NOUNS.file : r.unit === 'lines' ? NOUNS.line : NOUNS.result);
    case 'web':
      return r.count ? count(r.count, NOUNS.result) : r.text && v.url ? bytes(new Blob([r.text]).size) : '';
    case 'agent':
      return [r.tools && count(r.tools, NOUNS.step), r.tokens && tr(`${tokens(r.tokens)} توكن`, `${tokens(r.tokens)} tokens`), r.ms && duration(r.ms)].filter(Boolean).join(' · ');
    default:
      return '';
  }
}

// root: مجلد المشروع
export function toolLine(item: ToolItem, root = ''): ToolLine {
  const { kind, status } = item;
  const view = item.view ?? {};
  const busy = status === 'running' || status === 'preparing' || item.inBackground === true;
  const line: ToolLine = { verb: VERBS[kind][busy ? 0 : 1], target: item.hint ?? '', code: false, detail: detailOf(item) };
  if (!item.view) return { ...line, code: kind === 'read' || kind === 'edit' };
  switch (kind) {
    case 'read':
    case 'edit': {
      const path = view.path ?? '';
      if (kind === 'edit' && (view.change === 'create' || view.change === 'write')) line.verb = busy ? tr('يكتب', 'Writing') : tr('كتب', 'Wrote');
      return { ...line, target: path, code: true, path: isInProject(path) ? path : undefined };
    }
    case 'command':
      return view.title ? { ...line, target: view.title } : { ...line, target: shortCommand(view.command ?? '', root), code: true };
    case 'search':
      if (view.mode === 'files') line.verb = busy ? tr('يدوّر ملفات', 'Finding files') : tr('دوّر ملفات', 'Found files');
      return { ...line, target: [view.pattern, view.path].filter(Boolean).join('  ←  '), code: true };
    case 'web':
      if (view.url) return { ...line, verb: busy ? tr('يفتح صفحة', 'Opening page') : tr('فتح صفحة', 'Opened page'), target: shortUrl(view.url), code: true };
      return { ...line, target: view.query ?? '' };
    case 'agent':
      return { ...line, target: view.title ?? '' };
    case 'question':
      return { ...line, target: view.questions?.map((q) => q.header || q.question).join(tr('، ', ', ')) ?? '' };
    case 'skill':
      return { ...line, target: view.name ?? '', code: true };
    case 'background':
      return { ...line, verb: BACKGROUND[view.action ?? ''] ?? line.verb, target: view.title ?? '' };
    case 'team':
      return { ...line, ...teamLine(view) };
    case 'issues':
      return { ...line, ...issuesLine(view) };
    case 'mcp':
      return { ...line, target: `${view.server} › ${view.tool}`, code: true };
    case 'other':
      return { ...line, target: view.tool ?? item.name, code: true };
    default:
      return line;
  }
}

// السطر الحي تحت المحادثة: شنو يسوي هسه
export function liveLabel(state: ChatState, now = Date.now()): string {
  const { status, compacting, retry, tasks, items } = state;
  if (status === 'waiting') return tr('ينتظر قرارك', 'Waiting for your decision');
  if (status === 'starting') return tr('يجهّز نفسه', 'Getting ready');
  if (compacting) return tr('يلخّص القديم حتى تفضى الذاكرة', 'Summarizing older messages to free up memory');
  if (retry) {
    const seconds = Math.ceil((retry.until - now) / 1000);
    return tr(`${RETRY[retry.code ?? ''] ?? 'Claude ما رد'}. يعيد المحاولة ${seconds > 0 ? `بعد ${seconds} ث` : 'هسه'} (${retry.attempt} من ${retry.max})`, `${RETRY[retry.code ?? ''] ?? "Claude didn't respond"}. Trying again ${seconds > 0 ? `in ${seconds}s` : 'now'} (${retry.attempt} of ${retry.max})`);
  }
  const last = items.findLast((i) => !i.parent);
  if (last?.type === 'text' && last.streaming) return tr('يكتب', 'Writing');
  // الأدوات ممكن تشتغل سوا، فالأخيرة تخلص قبل اللي فوقها
  const working = items.filter((i): i is ToolItem => i.type === 'tool' && !i.parent && (i.status === 'running' || i.status === 'preparing'));
  if (working.some((i) => i.kind === 'agent' && i.status === 'running')) return tr('ينتظر الـ agent الفرعي يخلّص', 'Waiting for the subagent to finish');
  const task = tasks.find((t) => t.status === 'in_progress');
  if (task) return task.active || task.title;
  return working.length ? tr('يشتغل', 'Working') : tr('يفكر', 'Thinking');
}

// عنوان بطاقة الموافقة: شنو يريد يسوي، وعلى شنو
export function askLine({ kind, view, tool }: RequestCard): { title: string; target: string; code: boolean } {
  const line = (title: string, target = '', code = true) => ({ title, target, code });
  switch (kind) {
    case 'edit':
      return line(view.change === 'create' ? tr('يريد يكتب ملف جديد', 'It wants to write a new file') : tr('يريد يعدّل ملف', 'It wants to edit a file'), view.path);
    case 'command':
      return line(tr('يريد يشغّل أمر', 'It wants to run a command'), view.title, false);
    case 'read':
      return line(tr('يريد يقرا ملف', 'It wants to read a file'), view.path);
    case 'search':
      return line(tr('يريد يبحث بملفات', 'It wants to search files'), view.path || view.pattern);
    case 'web':
      return view.url ? line(tr('يريد يفتح صفحة', 'It wants to open a page'), view.url) : line(tr('يريد يبحث بالويب عن', 'It wants to search the web for'), view.query, false);
    case 'agent':
      return line(tr('يريد يكلّف agent فرعي', 'It wants to use a subagent'), view.title, false);
    case 'skill':
      return line(tr('يريد يستخدم مهارة', 'It wants to use a skill'), view.name);
    case 'plan_start':
      return line(tr('يريد يخطط قبل ما يبدي', 'It wants to plan before it starts'));
    case 'background':
      return line(tr('يريد يتابع شغل بالخلفية', 'It wants to follow background work'), view.title, false);
    case 'mcp':
      return line(tr('يريد يستخدم أداة خارجية', 'It wants to use an external tool'), `${view.server} › ${view.tool}`);
    default:
      return line(tr('يريد يستخدم أداة', 'It wants to use a tool'), view.tool ?? tool);
  }
}

// القراءات والبحوث المتتالية بسطر واحد: «قرا 3 ملفات، وبحث مرتين»
export function quietLine(items: ToolItem[]): string {
  const busy = items.some((i) => i.status === 'running' || i.status === 'preparing');
  const files = new Set(items.filter((i) => i.kind === 'read').map((i) => i.view?.fullPath ?? i.id)).size;
  const searches = items.filter((i) => i.kind === 'search').length;
  const times = searches === 1 ? tr('مرة', 'once') : searches === 2 ? tr('مرتين', 'twice') : searches <= 10 ? tr(`${searches} مرات`, `${searches} times`) : tr(`${searches} مرة`, `${searches} times`);
  const parts = [
    files && `${busy ? tr('يقرا', 'reading') : tr('قرا', 'read')} ${count(files, NOUNS.file)}`,
    searches && `${busy ? tr('يبحث', 'searching') : tr('بحث', 'searched')} ${times}`,
  ].filter(Boolean);
  const line = parts.join(tr('، و', ', '));
  return line.charAt(0).toUpperCase() + line.slice(1);
}
