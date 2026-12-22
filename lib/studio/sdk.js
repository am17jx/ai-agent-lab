// الربط وية Claude Agent SDK: تحميله، وتنظيف البيئة، وخيارات تشغيل الجلسة.
// الـ SDK يشغّل Claude Code نفسه كعملية لكل جلسة، ويستخدم تسجيل الدخول الموجود على الجهاز
const { version } = require('../../package.json');

const CLIENT = `ai-agent-lab/${version}`;

let loading;
const loadSdk = () => (loading ??= import('@anthropic-ai/claude-agent-sdk'));

// إذا السيرفر نفسه اشتغل من داخل Claude Code، هاي المتغيرات تخص الجلسة الأم. لو وصلت لجلساتنا تتلخبط وياها،
// فنشيلها. إعدادات المستخدم نفسه (مثل CLAUDE_CONFIG_DIR) تبقى
const PARENT_SESSION_VARS = [
  'CLAUDECODE', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_EMIT_STARTUP_TIMING', 'CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING', 'CLAUDE_CODE_ENABLE_TASKS',
  'CLAUDE_CODE_HOST_HONORS_DEFAULT_TO_NO_IN_DIFF', 'CLAUDE_CODE_QUESTION_PREVIEW_FORMAT', 'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
  'CLAUDE_CODE_STARTUP_FAILURE_RESULTS', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_EFFORT', 'CLAUDE_PID', 'CLAUDE_PLUGIN_DATA', 'MCP_CONNECTION_NONBLOCKING',
];

function childEnv(base = process.env) {
  const env = { ...base };
  if (env.CLAUDECODE) for (const name of PARENT_SESSION_VARS) delete env[name];
  return {
    ...env,
    CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT,
    CLAUDE_CODE_ENABLE_TODO_TOOLS: '1', // شريط المهام بالواجهة يعتمد عليها
    CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1', // نعرف بالضبط متى خلصت الجولة
  };
}

// أدوات ما إلها معنى بهاي الواجهة: جدولة، وإشعارات، ومزامنة مشاريع claude.ai، وتبديل مجلد العمل
const UNUSED_TOOLS = [
  'CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup', 'RemoteTrigger', 'PushNotification', 'SendToProject', 'SendToProjectContext',
  'DesignSync', 'ListAgents', 'ReportFindings', 'McpTaskCheck', 'EnterWorktree', 'ExitWorktree',
];

const MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// موديلات Codex تبدي بهذا، مثل codex:gpt-5.6-luna (شوف codex.js). الباقي كله Claude
const CODEX = 'codex:';
const isCodex = (model) => typeof model === 'string' && model.startsWith(CODEX);
const engineOf = (model) => (isCodex(model) ? 'codex' : 'claude');
const ENGINES = { claude: 'Claude', codex: 'Codex' };

const APP_PROMPT = `You are running inside Agent Lab, a local web app that shows this conversation next to the project's files and their git changes. Your replies are rendered as Markdown. When you mention a file of the project, write its path relative to the project root in backticks, with the line number when it helps (\`src/app.ts\` or \`src/app.ts:42\`): the app turns it into a link that opens the file. The user has no terminal in front of them here, so don't ask them to press terminal keys or to type commands that only exist in the terminal interface. This app and the user's other projects run on this same computer, often on Node.js. When you start a program, keep its process id, and when you finish stop only that process, by its id. Never stop programs by name (\`taskkill /IM\`, \`killall\`, \`pkill\`, \`Stop-Process -Name\`), because that also closes the user's other programs and this app.`;

// إضافات المستخدم (plugins) ممكن تضيف تعليمات لكل جلسة، مثل «اسأل المستخدم قبل ما تبدي»، وهاي توقف شغل الفريق.
// فأعضاء الفريق يشتغلون بدونها، وقواعد المنع والتعليمات مال المستخدم تبقى
async function pluginsOff(sdk) {
  try {
    const { effective } = await sdk.resolveSettings({ settingSources: ['user'] });
    return Object.fromEntries(Object.keys(effective.enabledPlugins ?? {}).map((name) => [name, false]));
  } catch {
    return {};
  }
}

// خيارات query() لجلسة وحدة.
//   cwd            مجلد المشروع          loadSettings   نحمّل إعدادات المشروع (المستخدم وثق بيه، أو ما بيه شي يشتغل لوحده)
//   resume         الجلسة موجودة ونكملها، وإلا ننشئ وحدة بنفس الـ id
//   rules          أوامر وافق عليها المستخدم «دائمًا» بهذا المشروع، مثل Bash(npm test:*)
//   skillOverrides مهارات طفاها المستخدم بهذا المشروع: { name: 'off' }
//   member         عضو بفريق: { append, mcpServers, disallowedTools }، بدون الخدمات المربوطة وبدون plugins.
//                  mcpServers دالة: سيرفر الأدوات ينربط بعملية وحدة بس، فكل عملية تاخذ واحد جديد
//   extra          لأي جلسة: { append, disallowedTools, mcpServers }، مثل قائمة المشاكل وتعليمات الفحص
async function buildOptions(sdk, { id, cwd, resume, loadSettings, settings, rules = [], skillOverrides = {}, member, extra, canUseTool, stderr, env }) {
  const servers = { ...(await extra?.mcpServers?.()), ...(await member?.mcpServers()) };
  const ours = Object.keys(servers).map((name) => `mcp__${name}__*`); // أدوات البرنامج نفسه ما تحتاج موافقة
  const options = {
    cwd,
    env: childEnv(env),
    permissionMode: settings.mode,
    systemPrompt: { type: 'preset', preset: 'claude_code', append: [APP_PROMPT, extra?.append, member?.append].filter(Boolean).join('\n\n') },
    tools: { type: 'preset', preset: 'claude_code' },
    settingSources: loadSettings ? ['user', 'project', 'local'] : ['user'],
    allowedTools: ours,
    disallowedTools: [...UNUSED_TOOLS, ...(extra?.disallowedTools ?? []), ...(member?.disallowedTools ?? [])],
    includePartialMessages: true,
    forwardSubagentText: true,
    enableFileCheckpointing: true,
    extraArgs: { 'replay-user-messages': null }, // يرجعلنا رقم كل رسالة لما توصل، وهو نقطة التراجع
    canUseTool,
    stderr,
  };
  if (resume) options.resume = id;
  else options.sessionId = id;
  if (settings.model && settings.model !== 'default') options.model = settings.model;
  if (settings.effort) options.effort = settings.effort;
  if (settings.mode === 'bypassPermissions') options.allowDangerouslySkipPermissions = true;
  if (member || settings.connectors === false) options.strictMcpConfig = true;
  if (Object.keys(servers).length) options.mcpServers = servers;
  // قواعد المستخدم تروح بالإعدادات، مو بـ allowedTools: ذيج تنلصق بفواصل بسطر أوامر واحد، والقاعدة اللي بيها قوس تنقص بنصها
  const allow = [...rules, ...(member ? ours : [])];
  const flags = {
    ...(Object.keys(skillOverrides).length && { skillOverrides }),
    ...(member && { enabledPlugins: await pluginsOff(sdk) }),
    ...(allow.length && { permissions: { allow } }),
  };
  if (Object.keys(flags).length) options.settings = flags;
  return options;
}

// طابور إدخال: نضيف رسائل بأي وقت، والـ SDK يقراها وحدة وحدة. الإغلاق ينهي الجلسة بهدوء
function inputChannel() {
  const queue = [];
  let wake;
  let closed = false;
  return {
    push(message) {
      queue.push(message);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        while (queue.length) yield queue.shift();
        if (closed) return;
        await new Promise((resolve) => { wake = resolve; });
      }
    },
  };
}

// الجلسة محفوظة؟ getSessionInfo ما تكفي: ترجع فارغ همين لجلسة موجودة ما بيها ملخص، مثل عضو فريق كل رسائله من التطبيق
const isSaved = async (sdk, id, dir) =>
  Boolean(await sdk.getSessionInfo(id, { dir })) || (await sdk.getSessionMessages(id, { dir, limit: 1, includeSystemMessages: true })).length > 0;

module.exports = { CODEX, ENGINES, isCodex, engineOf, loadSdk, isSaved, childEnv, buildOptions, inputChannel, MODES, EFFORTS, UNUSED_TOOLS, APP_PROMPT };
