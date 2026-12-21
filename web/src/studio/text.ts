// نصوص الواجهة للقيم الثابتة الجاية من السيرفر: أوضاع، ومستويات، وأخطاء، وأسباب توقف.
// السيرفر يرسل كود، والكلام للمستخدم كله هنا
import { resetTime, tokens } from './format';
import { tr } from './lang';
import type { AutoRunItem, ChangeStatus, CheckRun, ConflictWhy, Effort, Info, Issue, IssueKind, IssueStatus, Limits, MemberStatus, Mode, ModelInfo, NoticeItem, OverBudget, Place, RunInfo, Severity, TaskStatus, TeamReason, TeamStatus, TurnItem } from './types';

export const MODES: Record<Mode, { name: string; note: string }> = {
  default: { name: tr('يسألني', 'Ask me'), note: tr('يقرا بحرية، ويسألك قبل كل تعديل وقبل كل أمر', 'Reads freely, and asks you before every edit and every command') },
  acceptEdits: { name: tr('يعدّل لوحده', 'Edit by itself'), note: tr('يعدّل ملفات المشروع بدون سؤال، ويسألك قبل الأوامر', 'Edits project files without asking, and asks you before commands') },
  plan: { name: tr('يخطط أول', 'Plan first'), note: tr('يقرا ويبحث ويكتب خطة، وما يغيّر شي لحد ما توافق عليها', 'Reads, researches and writes a plan, and changes nothing until you approve it') },
  auto: { name: tr('تلقائي', 'Automatic'), note: tr('كل خطوة تنفحص قبل ما تصير: الآمنة تمشي لوحدها، والخطرة توقف', 'Every step is judged first: safe ones go ahead, risky ones stop') },
  bypassPermissions: { name: tr('بدون أسئلة', 'No questions'), note: tr('ينفّذ كل شي بدون ما يسأل. بس لمشروع عندك نسخة منه', 'Does everything without asking. Only for a project you have a copy of') },
};

const FAMILIES: [RegExp, string][] = [
  [/opus/, tr('للشغل المعقد ولليومي', 'For complex and everyday work')],
  [/fable/, tr('لأصعب المهام، ويصرف أكثر من حدك', 'For the hardest tasks, and uses more of your limit')],
  [/sonnet/, tr('سريع، ويصرف أقل', 'Fast, and uses less')],
  [/haiku/, tr('الأسرع، للأشياء البسيطة', 'The fastest, for simple things')],
];
export const modelNote = (m: ModelInfo) => FAMILIES.find(([match]) => match.test(m.resolved || m.value))?.[1] ?? m.description;

export type Engine = 'claude' | 'codex';
export const engineOf = (model: string | undefined): Engine => (model?.startsWith('codex:') ? 'codex' : 'claude'); // مثل السيرفر

// اختيار محفوظ لموديل Codex والربط انطفى: نرجع لـ Claude
export const usableModel = (model: string, info?: Info) => (info?.codex?.state === 'off' && engineOf(model) === 'codex' ? 'default' : model);

// اسم الموديل المختار. 'default' يعني الموديل اللي ينصح بيه Claude هسه، فنعرض اسمه الفعلي
export function modelName(value: string, models: ModelInfo[]): string {
  const model = models.find((m) => m.value === value);
  if (value !== 'default') return model?.name ?? value.replace(/^codex:/, '');
  return models.find((m) => m.value !== 'default' && m.resolved === model?.resolved)?.name ?? tr('الافتراضي', 'Default');
}

export const EFFORTS: Record<Effort, string> = { low: tr('خفيف', 'Light'), medium: tr('متوسط', 'Medium'), high: tr('عالي', 'High'), xhigh: tr('عالي جدًا', 'Very high'), max: tr('الأقصى', 'Maximum') };

export const PLACES: Record<Place['kind'], string> = {
  home: tr('مجلدك الرئيسي', 'Your home folder'), desktop: tr('سطح المكتب', 'Desktop'), documents: tr('المستندات', 'Documents'), downloads: tr('التنزيلات', 'Downloads'), code: tr('مجلد مشاريع', 'Projects folder'), drive: tr('قرص', 'Drive'),
};

export const CHANGES: Record<ChangeStatus, { letter: string; name: string; className: string }> = {
  modified: { letter: 'M', name: tr('تعدّل', 'Edited'), className: 'text-sky' },
  added: { letter: 'A', name: tr('انضاف', 'Added'), className: 'text-sky-light' },
  untracked: { letter: 'U', name: tr('جديد', 'New'), className: 'text-sky-light' },
  deleted: { letter: 'D', name: tr('انحذف', 'Deleted'), className: 'text-danger' },
  renamed: { letter: 'R', name: tr('تغيّر اسمه', 'Renamed'), className: 'text-sky' },
  conflict: { letter: '!', name: tr('تعارض', 'Conflict'), className: 'text-amber' },
};

// إعدادات بالمشروع تشتغل لوحدها (نافذة الثقة)
export const AUTO_RUN: Record<AutoRunItem['kind'], { title: string; note: string }> = {
  hooks: { title: tr('أوامر تلقائية (hooks)', 'Automatic commands (hooks)'), note: tr('تشتغل لوحدها مع خطوات الـ Agent', "Run by themselves with the agent's steps") },
  mcp: { title: tr('أدوات خارجية (MCP)', 'External tools (MCP)'), note: tr('برامج أو خوادم تنفتح مع بداية المحادثة', 'Programs or servers that open when a chat starts') },
  permissions: { title: tr('صلاحيات جاهزة', 'Ready-made permissions'), note: tr('أشياء يسويها الـ Agent بدون ما يسألك', 'Things the agent does without asking you') },
  env: { title: tr('متغيرات بيئة', 'Environment variables'), note: tr('تنضاف لكل أمر يشتغل', 'Added to every command that runs') },
  programs: { title: tr('برامج وإضافات', 'Programs and plugins'), note: tr('تشتغل أو تتحمّل مع Claude', 'Run or load with Claude') },
  skills: { title: tr('مهارات وأوامر المشروع', 'Project skills and commands'), note: tr('تقدر تعطي نفسها صلاحيات لما تنستخدم', 'Can give themselves permissions when used') },
  git: { title: tr('إعدادات git خاصة', 'Special git settings'), note: tr('تشغّل برنامج مع أوامر git العادية', 'Run a program with ordinary git commands') },
  unreadable: { title: tr('ملف إعدادات ما انقرا', "A settings file that couldn't be read"), note: tr('ما نعرف شنو بيه', "We don't know what's in it") },
};

export const SUBSCRIPTIONS: Record<string, string> = { max: 'Max', pro: 'Pro', team: 'Team', enterprise: 'Enterprise', API: 'API' };
export const planName = (plan: string) => (plan ? SUBSCRIPTIONS[plan] ?? plan.replace(/^claude[_ ]?/i, '').replace(/^\w/, (c) => c.toUpperCase()) : '');

export const WINDOWS: Record<string, { short: string; name: string }> = {
  five_hour: { short: tr('5 س', '5h'), name: tr('حد الخمس ساعات', 'Five-hour limit') },
  seven_day: { short: tr('أسبوع', 'Week'), name: tr('حد الأسبوع', 'Weekly limit') },
  day: { short: tr('يوم', 'Day'), name: tr('حد اليوم', 'Daily limit') },
};

// أخطاء Claude: شنو صار، وشنو يسوي المستخدم
const API_ERRORS: Record<string, string> = {
  authentication_failed: tr('Claude مو مسجّل دخول على هذا الجهاز. افتح الترمينال واكتب claude، وبيه اكتب /login، وبعدها أرسل رسالتك من جديد.', "Claude isn't signed in on this computer. Open a terminal and type claude, type /login in it, then send your message again."),
  oauth_org_not_allowed: tr('هذا الحساب ما مسموحله يستخدم Claude بهذا المكان. راجع صاحب الحساب أو سجّل بحساب ثاني.', "This account isn't allowed to use Claude here. Check with the account owner or sign in with another account."),
  billing_error: tr('في مشكلة بالدفع أو الرصيد بحساب Claude.', "There's a problem with billing or credit on the Claude account."),
  overloaded: tr('سيرفرات Claude مزدحمة هسه. انتظر شوية وأرسل من جديد.', "Claude's servers are busy right now. Wait a moment and send again."),
  server_error: tr('صار خطأ بسيرفرات Claude. جرّب بعد شوية.', "Something went wrong on Claude's servers. Try again in a moment."),
  model_not_found: tr('هذا الموديل ما متاح لحسابك. اختار موديل ثاني من تحت.', "This model isn't available to your account. Choose another model below."),
  invalid_request: tr('Claude رفض الطلب.', 'Claude refused the request.'),
  max_output_tokens: tr('الجواب انقطع لأنه طويل. اكتب «كمّل».', "The answer was cut off because it's long. Type “continue”."),
};

export function limitText(limits: Limits | null | undefined, now = Date.now()) {
  const full = limits?.windows.find((w) => w.used >= 1);
  const at = full?.resetsAt ?? limits?.resetsAt;
  return tr(`وصلت حد الاستخدام مال اشتراكك.${at && at > now ? ` يرجع ${resetTime(at, now)}.` : ''}`, `You've reached your plan's usage limit.${at && at > now ? ` It resets ${resetTime(at, now)}.` : ''}`);
}

export const CONFLICTS: Record<ConflictWhy, string> = {
  both: tr('أنت والـ Agent غيّرتوا نفس المكان، فما كتبنا فوق شغلك.', "You and the agent changed the same place, so we didn't overwrite your work."),
  deleted: tr('أنت حذفت هذا الملف بمشروعك، والـ Agent عدّله.', 'You deleted this file in your project, and the agent edited it.'),
  changed: tr('أنت عدّلت هذا الملف بمشروعك، والـ Agent حذفه.', 'You edited this file in your project, and the agent deleted it.'),
  exists: tr('بمشروعك ملف ثاني بنفس الاسم.', 'Your project has another file with the same name.'),
  special: tr('هذا رابط أو مشروع داخلي، وما يندمج من هنا.', "This is a link or a nested project, and can't be merged from here."),
};

const overText = (b?: OverBudget) => (!b ? tr('وصل سقف الصرف', 'Spending cap reached') : b.by === 'tokens' ? tr(`وصل سقف الصرف: ${tokens(b.used)} من ${tokens(b.cap)} توكن`, `Spending cap reached: ${tokens(b.used)} of ${tokens(b.cap)} tokens`) : tr(`وصل سقفك من ${b.engine ? 'حد Codex' : 'حد الـ 5 ساعات'}: ${b.used}%${b.resetsAt ? `، ويتجدد ${resetTime(b.resetsAt)}` : ''}`, `Your cap on the ${b.engine ? 'Codex' : '5-hour'} limit was reached: ${b.used}%${b.resetsAt ? `, resets ${resetTime(b.resetsAt)}` : ''}`));

export function noticeText(item: NoticeItem, limits?: Limits | null): { text: string; detail?: string } {
  switch (item.code) {
    case undefined:
    case 'output':
      return { text: item.text };
    case 'stopped':
      return { text: tr('وقّفته', 'You stopped it') };
    case 'budget':
      return { text: `${overText(item.budget)}. ${item.budget?.by === 'limit' ? tr('ارفع السقف أو انتظر', 'Raise the cap or wait') : tr('اكتب «كمّل» إذا تريده يستمر', 'Type “continue” if you want it to go on')}.` };
    case 'rewound':
      return { text: tr('رجّعت ملفات المشروع لحالتها قبل هاي الرسالة', "You restored the project's files to how they were before this message") };
    case 'refusal':
      return { text: tr('Claude ما يكدر يكمل بهذا الطلب.', "Claude can't continue with this request."), detail: item.text };
    case 'compact_failed':
      return { text: tr('ما انضغطت المحادثة.', "The chat couldn't be summarized."), detail: item.text };
    case 'rate_limit':
      return { text: limitText(limits), detail: item.text };
    case 'unknown':
      return { text: tr('صار خطأ وية Claude.', 'Something went wrong with Claude.'), detail: item.text };
    default:
      return { text: API_ERRORS[item.code] ?? item.text, detail: API_ERRORS[item.code] ? item.text : undefined };
  }
}

const TURN_REASONS: Record<string, string> = {
  error_max_turns: tr('وقف لأنه وصل أقصى عدد خطوات. اكتب «كمّل» إذا تريده يستمر.', 'It stopped at the maximum number of steps. Type “continue” if you want it to go on.'),
  error_max_budget_usd: tr('وقف لأنه وصل حد الكلفة.', 'It stopped at the cost limit.'),
  error_during_execution: tr('وقف بسبب خطأ.', 'It stopped because of an error.'),
};
export const turnError = (item: TurnItem) => TURN_REASONS[item.reason ?? ''] ?? tr('وقف بسبب خطأ.', 'It stopped because of an error.');

export const RETRY: Record<string, string> = {
  codex: tr('Codex ما رد', "Codex didn't respond"),
  overloaded: tr('سيرفرات Claude مزدحمة', "Claude's servers are busy"), rate_limit: tr('وصلت حد الاستخدام', "You've reached the usage limit"), server_error: tr('خطأ بسيرفرات Claude', "Error on Claude's servers"),
};

export const TASKS: Record<TaskStatus, string> = { pending: tr('تنتظر دورها', 'Waiting'), in_progress: tr('شغالة', 'In progress'), completed: tr('خلصت', 'Done'), blocked: tr('معلّقة', 'On hold') };
export const MEMBERS: Record<MemberStatus, string> = { waiting: tr('ينتظر قرارك', 'Waiting for your decision'), working: tr('يشتغل', 'Working'), error: tr('وقف بخطأ', 'Stopped with an error'), held: tr('أوقفته', 'You stopped it'), idle: tr('فاضي', 'Free') };
export const TEAMS: Record<TeamStatus, string> = { running: tr('يشتغل', 'Working'), paused: tr('متوقف وينتظرك', 'Paused, waiting for you'), stopped: tr('أوقفته', 'You stopped it'), done: tr('خلص', 'Finished') };

export const KINDS: Record<IssueKind, string> = {
  security: tr('أمان', 'Security'), bug: tr('خطأ بالكود', 'Bug'), runtime: tr('خطأ وقت التشغيل', 'Runtime error'), design: tr('تصميم', 'Design'), performance: tr('أداء', 'Performance'), tests: tr('اختبارات', 'Tests'), deps: tr('مكتبات', 'Packages'), quality: tr('صيانة', 'Maintenance'),
};
export const SEVERITIES: Record<Severity, string> = { critical: tr('حرجة', 'Critical'), high: tr('مهمة', 'High'), medium: tr('متوسطة', 'Medium'), low: tr('بسيطة', 'Low') };
export const ISSUE_STATUS: Record<IssueStatus, string> = { open: tr('مفتوحة', 'Open'), fixing: tr('تنحل هسه', 'Being fixed'), verifying: tr('نتأكد من التصليح', 'Verifying the fix'), resolved: tr('انحلت', 'Resolved'), ignored: tr('متروكة', 'Dismissed') };
export const VERIFY_NAME = tr('التحقق من التصليح', 'Fix verification');
export const CHECK_STATUS: Record<CheckRun['status'], string> = { queued: tr('ينتظر دوره', 'Waiting its turn'), running: tr('يشتغل', 'Working'), done: tr('خلص', 'Done'), stopped: tr('وقف قبل ما يكمل', 'Stopped before it finished'), error: tr('وقف بخطأ', 'Stopped with an error') };
export const RUN_STATUS: Record<RunInfo['status'], string> = { running: tr('شغال', 'Running'), done: tr('خلص', 'Finished'), failed: tr('وقف بخطأ', 'Stopped with an error'), stopped: tr('أوقفته', 'You stopped it') };
export const PLACES_USED: Record<string, string> = { chat: tr('المحادثات', 'Chats'), team: tr('الفرق', 'Teams'), check: tr('الفحوصات', 'Checks'), report: tr('التقارير', 'Reports'), outside: tr('برا البرنامج (ترمينال أو محرر)', 'Outside the app (terminal or editor)') };

// منين جتي المشكلة
export function sourceText({ type, by }: Issue['source'], checkName: (id: string) => string): string {
  switch (type) {
    case 'check':
      return tr(`فحص ${checkName(by ?? '')}`, `${checkName(by ?? '')} check`);
    case 'run':
      return tr(`وقت تشغيل ${by ?? ''}`, `While running ${by ?? ''}`);
    case 'browser':
      return tr('من المتصفح', 'From the browser');
    case 'chat':
      return tr('لاحظها الـ Agent', 'Noticed by the agent');
    case 'team':
      return tr(`لاحظها ${personName(by ?? '')}`, `Noticed by ${personName(by ?? '')}`);
    case 'user':
      return tr('ضفتها أنت', 'Added by you');
  }
}

export const LEAD_NAME = tr('القائد', 'Lead');
// أسماء داخلية بلوحة الفريق. باقي الأسماء يختارها القائد
const PEOPLE = new Map([['lead', LEAD_NAME], ['user', tr('أنت', 'You')], ['board', tr('اللوحة', 'Board')], ['all', tr('الكل', 'All')]]);
export const personName = (name: string) => PEOPLE.get(name) ?? name;

export function teamReason(reason: TeamReason | null): string {
  if (!reason) return '';
  const who = personName(reason.member ?? '');
  switch (reason.code) {
    case 'user':
      return tr('أوقفت الفريق. اضغط «كمّل» أو اكتب للقائد حتى يرجع للشغل.', 'You stopped the team. Press “Continue” or write to the lead to get it back to work.');
    case 'user_stopped':
      return tr(`أوقفت ${who}، وما بقى شي يتسوى بدونه. اكتبله، أو اضغط «كمّل».`, `You stopped ${who}, and nothing more can be done without them. Write to them, or press “Continue”.`);
    case 'turn_limit':
      return tr('الفريق اشتغل جولات هواي بدون توقف، فوقّفناه حتى تشوف. إذا الشغل ماشي صح اضغط «كمّل».', 'The team worked many turns without a break, so we paused it for you to take a look. If the work is going well, press “Continue”.');
    case 'stalled':
      return tr('القائد سكت وبعدها في مهام مفتوحة. اكتبله شنو تريد، أو اضغط «كمّل».', 'The lead went quiet with tasks still open. Write what you want, or press “Continue”.');
    case 'member_error':
      return tr(`${who} وقف بخطأ${reason.text ? `: ${reason.text}` : ''}. صلّح السبب واضغط «كمّل».`, `${who} stopped with an error${reason.text ? `: ${reason.text}` : ''}. Fix the cause and press “Continue”.`);
    case 'budget':
      return tr(`الفريق ${overText(reason.budget)}. ${reason.budget?.by === 'limit' ? 'ارفع السقف أو انتظر، وبعدها اضغط «كمّل».' : 'اضغط «كمّل» حتى ياخذ نفس القد مرة ثانية.'}`, `The team paused. ${overText(reason.budget)}. ${reason.budget?.by === 'limit' ? 'Raise the cap or wait, then press “Continue”.' : 'Press “Continue” to give it the same amount again.'}`);
    case 'stop_failed':
      return tr(`واحد من الفريق ما وقف${reason.text ? `: ${reason.text}` : ''}. جرّب توقفه من صفحته.`, `One team member didn't stop${reason.text ? `: ${reason.text}` : ''}. Try stopping them from their page.`);
    case 'restarted':
      return tr('البرنامج انطفى والفريق يشتغل. اضغط «كمّل» حتى يرجع كل واحد لشغله.', 'The app closed while the team was working. Press “Continue” to get everyone back to work.');
  }
}
