// طلبات الـ Agent اللي تنتظر المستخدم: موافقة على أداة، أو سؤال، أو خطة.
// هنا نحوّل طلب الـ SDK لبطاقة تنعرض، ونحوّل قرار المستخدم لجواب يفهمه الـ SDK
const { fail } = require('./errors');
const { killsByName } = require('./killsByName');
const { tr } = require('./language');
const { describeTool, str, cut } = require('./toolView');

const MAX_TEXT = 4000;
const PLAN_MODES = ['default', 'acceptEdits'];

const ruleText = (r) => (r.ruleContent === undefined ? r.toolName : `${r.toolName}(${r.ruleContent})`);

// «دائمًا»: الـ SDK يقترح شنو القاعدة. ننفذها لهاي الجلسة، والقواعد نحفظها وية المشروع بالتطبيق
// (مو بملف .claude/settings.local.json داخل مجلد المستخدم)
function alwaysOption(suggestions, suppress) {
  if (suppress || !Array.isArray(suggestions) || !suggestions.length) return null;
  const rules = suggestions.filter((s) => s.type === 'addRules' && s.behavior === 'allow').flatMap((s) => s.rules.map(ruleText));
  const mode = suggestions.find((s) => s.type === 'setMode')?.mode;
  const directories = suggestions.filter((s) => s.type === 'addDirectories').flatMap((s) => s.directories);
  if (!rules.length && !mode && !directories.length) return null;
  return { rules, mode, directories };
}

function createRequest({ id, toolName, input, options = {}, root, from, now = Date.now }) {
  const { kind, view } = describeTool(toolName, input, { root, live: true });
  const type = toolName === 'AskUserQuestion' ? 'question' : toolName === 'ExitPlanMode' ? 'plan' : 'permission';
  const kills = killsByName(input?.command);
  return {
    card: {
      id,
      type,
      tool: toolName,
      toolUseId: options.toolUseID,
      kind,
      view,
      from,
      reason: cut(str(options.decisionReason), 400) || undefined,
      blockedPath: options.blockedPath,
      careful: options.defaultToNo === true || kills || undefined, // الـ SDK يطلب إن الموافقة ما تصير بضغطة سريعة
      killsByName: kills || undefined,
      always: type === 'permission' ? alwaysOption(options.suggestions, options.suppressAlwaysAllowRule || kills) : null,
      at: now(),
    },
    input,
    suggestions: options.suggestions ?? [],
  };
}

const cleanText = (value) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

// قرار المستخدم ← { result: جواب للـ SDK, rules: قواعد تنحفظ وية المشروع, mode: الوضع الجديد }
function answerRequest({ card, input, suggestions }, decision = {}) {
  const message = cleanText(decision.message);
  if (!['allow', 'deny'].includes(decision.action)) throw fail('INVALID_INPUT', tr('القرار لازم يكون allow أو deny', 'The decision must be allow or deny'));

  if (card.type === 'question') {
    if (decision.action === 'deny') {
      return { result: { behavior: 'deny', message: message ? `The user didn't pick an option and wrote instead: ${message}` : 'The user skipped the question. Continue with your best judgment and say which choice you made.' } };
    }
    const given = decision.answers && typeof decision.answers === 'object' ? decision.answers : {};
    const answers = {};
    for (const q of card.view.questions) {
      const answer = cleanText(given[q.question]);
      if (!answer) throw fail('INVALID_INPUT', tr(`السؤال بعده بدون جواب: ${q.question}`, `This question has no answer yet: ${q.question}`));
      answers[q.question] = answer;
    }
    return { result: { behavior: 'allow', updatedInput: { ...input, answers } } };
  }

  if (card.type === 'plan') {
    if (decision.action === 'deny') {
      return { result: { behavior: 'deny', message: message ? `The user wants changes to the plan before you start. The user said:\n${message}` : 'The user wants to keep planning. Ask what to change, and don\'t start yet.' } };
    }
    const mode = PLAN_MODES.includes(decision.mode) ? decision.mode : 'default';
    return { result: { behavior: 'allow', updatedInput: input, updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }] }, mode };
  }

  if (decision.action === 'deny') {
    return {
      result: {
        behavior: 'deny',
        message: message
          ? `The user doesn't want to proceed with this tool use. To tell you how to proceed, the user said:\n${message}`
          : "The user doesn't want to proceed with this tool use, and it was not run. Don't try the same thing another way. Continue without it if you can, or stop and tell the user what you need.",
      },
    };
  }
  const always = decision.always === true && card.always;
  if (!always) return { result: { behavior: 'allow', updatedInput: input } };
  const session = suggestions
    .filter((s) => (s.type === 'addRules' && s.behavior === 'allow') || s.type === 'setMode' || s.type === 'addDirectories')
    .map((s) => ({ ...s, destination: 'session' }));
  return { result: { behavior: 'allow', updatedInput: input, updatedPermissions: session }, rules: card.always.rules, mode: card.always.mode };
}

module.exports = { createRequest, answerRequest, ruleText };
