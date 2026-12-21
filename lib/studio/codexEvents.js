// خطوات Codex ← نفس شكل أدوات Claude (Bash و Edit و Read ...)، فالواجهة والموافقات والتاريخ تشتغل عليها بدون فرق
const { diffLines } = require('./diff');
const { str } = require('./toolView');

const DECLINED = "The user doesn't want to proceed with this tool use, and it was not run.";

// Codex يغلّف كل أمر: /bin/zsh -lc 'npm test'، وممكن يخلط أكثر من نوع اقتباس. ينعرض الأمر نفسه.
// شكل ما نعرفه يبقى مثل ما هو، وكذلك $ و ` بدون \ داخل "": الشل الخارجي يغيّرها قبل ما يشتغل الأمر
const PIECE = /'([^']*)'|"((?:[^"\\$`]|\\[\s\S])*)"|\\([^\n])|([\w./:=@%+,-]+)/y;
function unwrapShell(command) {
  const body = /^(?:\S*\/)?(?:bash|zsh|sh) -l?c ([\s\S]+)$/.exec(command)?.[1];
  if (!body) return command;
  let text = '';
  PIECE.lastIndex = 0;
  while (PIECE.lastIndex < body.length) {
    const m = PIECE.exec(body);
    if (!m) return command;
    text += m[1] ?? m[2]?.replace(/\\(["\\$`])/g, '$1') ?? m[3] ?? m[4];
  }
  return text;
}

// unified diff ← نفس شكل structuredPatch
function parseHunks(diff) {
  const hunks = [];
  for (const line of diff.split('\n')) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (head) hunks.push({ oldStart: Number(head[1]), oldLines: Number(head[2] ?? 1), newStart: Number(head[3]), newLines: Number(head[4] ?? 1), lines: [] });
    else if (hunks.length && /^[ +-]/.test(line)) hunks.at(-1).lines.push(line);
  }
  return hunks;
}

const side = (hunk, skip) => hunk.lines.filter((l) => l[0] !== skip).map((l) => l.slice(1)).join('\n');

// تغيير ملف واحد ← { name, input, structured }
function editOf({ path, kind, diff }) {
  const file = kind.move_path || path;
  if (kind.type === 'add') return { name: 'Write', input: { file_path: file, content: diff }, structured: { filePath: file, type: 'create', content: diff, structuredPatch: [] } };
  if (kind.type === 'delete') return { name: 'Edit', input: { file_path: file, old_string: diff, new_string: '' }, structured: { filePath: file, type: 'update', structuredPatch: diffLines(diff, '') } };
  const hunks = parseHunks(diff);
  return { name: 'Edit', input: { file_path: file, edits: hunks.map((h) => ({ old_string: side(h, '+'), new_string: side(h, '-') })) }, structured: { filePath: file, type: 'update', structuredPatch: hunks } };
}

// commandActions تحليل تقريبي من Codex للعرض بس. الأمر اللي يوافق عليه المستخدم لازم يكون الأصلي كامل
const commandText = ({ command }) => unwrapShell(str(command));

function commandTool(item) {
  const [action, more] = item.commandActions ?? [];
  if (action && !more && action.type === 'read') return { name: 'Read', input: { file_path: action.path } };
  if (action && !more && action.type === 'search' && action.query) return { name: 'Grep', input: { pattern: action.query, ...(action.path && { path: action.path }) } };
  return { name: 'Bash', input: { command: commandText(item) } };
}

function commandResult(item) {
  const output = str(item.aggregatedOutput);
  if (!item.exitCode && item.status !== 'failed') return { content: output };
  if (item.exitCode === 1 && !output.trim() && commandTool(item).name === 'Grep') return { content: 'No matches found' };
  return { content: `Exit code ${item.exitCode ?? '?'}\n${output}`, error: true };
}

const texts = (list) => (list ?? []).map((c) => c.text ?? '').filter(Boolean).join('\n');

// خطوة وحدة ← الأدوات اللي تنعرض: [{ id, name, input }]. فارغ: مو أداة. toolName: اسم أداة البرنامج مثل ما تعرفه الواجهة
function toolsOf(item, toolName = (name) => name) {
  const { id } = item;
  switch (item.type) {
    case 'commandExecution':
      return [{ id, ...commandTool(item) }];
    case 'fileChange': // ممكن بيها أكثر من ملف: كل ملف بطاقة
      return item.changes.map((change, i) => ({ id: i ? `${id}:${i}` : id, ...editOf(change) }));
    case 'dynamicToolCall':
      return [{ id, name: toolName(item.tool), input: item.arguments ?? {} }];
    case 'mcpToolCall':
      return [{ id, name: `mcp__${item.server}__${item.tool}`, input: item.arguments ?? {} }];
    case 'webSearch':
      return [{ id, ...(item.action?.type === 'openPage' && item.action.url ? { name: 'WebFetch', input: { url: item.action.url } } : { name: 'WebSearch', input: { query: str(item.query) } }) }];
    case 'imageView':
      return [{ id, name: 'Read', input: { file_path: item.path } }];
    case 'collabAgentToolCall':
      return item.tool === 'spawnAgent' ? [{ id, name: 'Agent', input: { description: str(item.prompt).split('\n')[0].slice(0, 80), prompt: str(item.prompt), subagent_type: 'codex' } }] : [];
    default:
      return [];
  }
}

// نتيجة خطوة خلصت: { content, error }
function resultOf(item) {
  if (item.status === 'declined') return { content: DECLINED, error: true };
  switch (item.type) {
    case 'commandExecution':
      return commandResult(item);
    case 'fileChange':
      return item.status === 'failed' ? { content: 'The change could not be applied.', error: true } : { content: 'Done.' };
    case 'dynamicToolCall':
      return { content: texts(item.contentItems), error: item.success === false };
    case 'mcpToolCall':
      return item.error ? { content: str(item.error.message), error: true } : { content: texts(item.result?.content) };
    default:
      return { content: '', error: item.status === 'failed' };
  }
}

// أخطاء OpenAI توصل أحيانًا كـ JSON داخل النص
function errorText(error) {
  const text = str(error?.message);
  try {
    return JSON.parse(text).error.message || text;
  } catch {
    return text || 'Codex stopped with an error';
  }
}

module.exports = { toolsOf, resultOf, commandText, unwrapShell, parseHunks, errorText };
