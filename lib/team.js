// الفريق: تشغيل مستقل، مو خطوة بـ workflow. المستخدم يكتب الهدف وعدد الأعضاء،
// والقائد يسوي أدوار الأعضاء (team_planner)، وبعدين بكل جولة يقرر منو يشتغل (team_lead)،
// والعضو يشتغل بدوره (team_member). وإذا فيه ملفات، بالنهاية team_editor يكتب كل ملف تغيّر كامل
// (السيرفر ما يكتب شي: المستخدم يشوف التعديل ويكتبه على ملفه من المتصفح).
// التنفيذ ينحفظ بـ runs/ مثل أي تنفيذ، فيطلع بالتنفيذات.
const { createRun, runStep, saveRun } = require('./runLogger');
const { collectFiles, formatFiles, parseEdits } = require('./teamFiles');

const TEAM_MIN_SIZE = 1;
const TEAM_MAX_SIZE = 5;
const TEAM_MAX_TURNS = 10; // كل جولة قرار من القائد، وإذا اختار عضو فاستدعاء ثاني
const TEAM_HISTORY_LIMIT = 10; // كم رسالة من المحادثة تنرسل للـ agents، حتى الـ prompt ما يكبر بلا حد
const TEAM_DONE = 'done';
const LEAD = 'team_lead';
const PLANNER = 'team_planner';
const MEMBER = 'team_member';
const EDITOR = 'team_editor';
// الـ Agents اللي يستخدمها الفريق (شاشة الـ Agents تبينهم مستخدمين بـ «الفريق»)
const TEAM_AGENT_IDS = [PLANNER, LEAD, MEMBER, EDITOR];
// أسماء ما تصير لعضو: الواجهة تعرف منها منو يحچي (مثل team_editor يكتب الملفات)
const RESERVED_IDS = [...TEAM_AGENT_IDS, 'system', TEAM_DONE];
// المحرر يكتب كل ملف تغيّر كامل، فياخذ أطول من الباقين: 10 دقايق بدل دقيقتين
const EDITOR_TIMEOUT_MS = 600_000;

// حقول التنفيذ بالسجل: التفاصيل والقائمة تعرضهن بهالأسماء وبهالترتيب
const TEAM_INPUTS = {
  goal: { label: 'الهدف', type: 'textarea', required: true },
  size: { label: 'عدد الأعضاء', type: 'text', required: true },
  github: { label: 'رابط GitHub', type: 'text', required: false },
};

const invalidInput = (message) => Object.assign(new Error(message), { code: 'INVALID_INPUT' });

function validateTeamInput({ goal, size } = {}) {
  if (typeof goal !== 'string' || goal.trim() === '') throw invalidInput('اكتب الهدف: شنو تريد من الفريق؟');
  if (!Number.isInteger(size) || size < TEAM_MIN_SIZE || size > TEAM_MAX_SIZE) {
    throw invalidInput(`عدد الأعضاء لازم يكون عدد صحيح من ${TEAM_MIN_SIZE} لـ ${TEAM_MAX_SIZE}`);
  }
}

// roles من القائد: سطر لكل عضو "id: الدور". الشرطة أو الرقم ببداية السطر تنقبل
const ROLE_LINE = /^(?:[-*•]|\d+[.)])?\s*([a-z][a-z0-9_]{0,29})\s*:\s*(.+)$/;

function parseRoles(text, size) {
  const lines = String(text).split('\n').map((line) => line.trim()).filter(Boolean);
  const members = lines.map((line) => {
    const match = ROLE_LINE.exec(line);
    return match && { id: match[1], role: match[2].trim() };
  });
  const fail = (why) => Object.assign(new Error(`القائد ما سوّى أدوار صحيحة: ${why}`), { raw: text });
  if (members.length !== size) throw fail(`طلبنا ${size} وطلع ${members.length}`);
  if (members.some((m) => m === null)) throw fail('كل سطر لازم يكون "id: الدور"، والـ id حروف إنجليزية صغيرة وأرقام و _');
  const ids = members.map((m) => m.id);
  const reserved = ids.find((id) => RESERVED_IDS.includes(id));
  if (reserved) throw fail(`الـ id ${reserved} محجوز`);
  if (new Set(ids).size !== ids.length) throw fail('فيه id مكرر');
  return members;
}

// المحادثة والأعضاء نفس المصفوفات بسجل الخطوة، فكل save يحفظ آخر حالة.
// الملفات: محتواها كامل للقائد وهو يسوي الأدوار وللأعضاء، وأسماؤها بس للقائد بالجولات (حتى ما تتكرر بكل قرار)
async function playTeam({ goal, size, files }, { agents, members, conversation, save, log }) {
  save(); // الخطوة تبين بالواجهة وهو يسوي الأدوار
  const filesText = formatFiles(files);
  const fileNames = files.map((f) => f.name);
  const { roles } = await agents[PLANNER]({ goal, size, files: filesText });
  members.push(...parseRoles(roles, size));
  save();

  const history = () => conversation.slice(-TEAM_HISTORY_LIMIT);
  const say = (from, to, text) => {
    conversation.push({ from, to, text });
    save();
  };

  // قرار غلط من القائد جاي من AI: حالة متوقعة، فالتنفيذ ما يفشل. تنحسب جولة، والقائد يشوف الملاحظة بالمحادثة
  const note = (text) => {
    log(`الفريق: ${text}`);
    say('system', LEAD, text);
  };

  for (let turn = 1; turn <= TEAM_MAX_TURNS; turn++) {
    const decision = await agents[LEAD]({ goal, members, files: fileNames, history: history() });
    // task و result يقبلون null بإعدادات القائد، بس done بدون نتيجة أو عضو بدون مهمة قرار ناقص
    if (decision.next === TEAM_DONE) {
      if (typeof decision.result !== 'string') {
        note('done بدون result: لازم النتيجة النهائية نص');
        continue;
      }
      say(LEAD, TEAM_DONE, decision.result);
      if (files.length === 0) return { result: decision.result, turns: turn };
      // الملفات بعد التعديل: team_editor يركّب أجزاء الأعضاء على الأصل. ياخذ المحادثة كلها (مو آخر 10 بس)،
      // لأن التعديل ممكن صار بأول الجولات. edits = بس اللي تغيّر، وبأسماء من الملفات اللي استلمها الفريق.
      // إذا فشل (مثلًا خلصت المهلة لأن الملفات كبيرة)، نتيجة الفريق تبقى، وسبب الفشل بـ editsError.
      // وإذا وصل رد وما انقرا، ينحفظ كامل بـ editsRaw: بيه الملفات، فما يضيع
      let edited;
      try {
        ({ files: edited } = await agents[EDITOR](
          { goal, files: filesText, history: conversation, result: decision.result },
          { timeoutMs: EDITOR_TIMEOUT_MS }
        ));
        return { result: decision.result, turns: turn, edits: parseEdits(edited, files) };
      } catch (err) {
        log(`الفريق: ${EDITOR} فشل: ${err.message}`);
        const raw = err.raw ?? edited;
        return { result: decision.result, turns: turn, edits: [], editsError: err.message, ...(raw && { editsRaw: raw }) };
      }
    }
    const member = members.find((m) => m.id === decision.next);
    if (!member) {
      note(`next غير مسموح: ${JSON.stringify(decision.next)}. المسموح: ${[...members.map((m) => m.id), TEAM_DONE].join('، ')}`);
      continue;
    }
    if (typeof decision.task !== 'string') {
      note(`ما فيه task لـ ${member.id}: لازم مهمة نص`);
      continue;
    }
    say(LEAD, member.id, decision.task);
    const { result } = await agents[MEMBER]({ role: member.role, goal, task: decision.task, files: filesText, history: history() });
    say(member.id, LEAD, result);
  }
  throw new Error(`الفريق ما خلص خلال ${TEAM_MAX_TURNS} جولات: القائد ما قال done`);
}

// input: { goal, size, files?: [{ name, content }], github?: رابط }
// options: agents (الافتراضي agents/registry.js، والاختبارات تمرر وهميين)، runsDir، و log، و fetch (لـ GitHub، والاختبارات تمرر وهمي)،
// و onStart تُستدعى بالسجل بعد ما ينحفظ بحالة running (السيرفر يرجع منها runId بدون انتظار)
async function runTeam(input, options = {}) {
  const { runsDir, log = console.log } = options;
  validateTeamInput(input);
  const goal = input.goal.trim();
  const { size } = input;
  const agents = options.agents ?? require('../agents/registry').loadAgents();
  for (const id of TEAM_AGENT_IDS) {
    if (typeof agents[id] !== 'function') throw new Error(`الـ Agent ${id} مو موجود بـ agents/config/`);
  }
  // الملفات تنقرا قبل السجل: الرابط الغلط أو الملف الكبير يرجع خطأ قبل ما يبدأ أي شي
  const { files, skipped } = await collectFiles(input, { fetch: options.fetch });
  const github = typeof input.github === 'string' && input.github.trim() ? input.github.trim() : undefined;

  const run = createRun('الفريق', { goal, size, ...(github && { github }) }, { kind: 'team', definition: { inputs: TEAM_INPUTS } });
  saveRun(run, runsDir);
  options.onStart?.(run);

  const members = [];
  const conversation = [];
  const save = () => saveRun(run, runsDir);
  try {
    run.output = await runStep(
      run,
      'team',
      { goal, size, files }, // المحتوى كامل بمدخل الخطوة، حتى يبين شنو استلم الفريق
      () => playTeam({ goal, size, files }, { agents, members, conversation, save, log }),
      {
        lead: LEAD,
        members,
        maxTurns: TEAM_MAX_TURNS,
        files: files.map((f) => ({ name: f.name, chars: f.content.length })),
        skippedFiles: skipped,
        conversation,
        ...(files.length > 0 && { editor: EDITOR }), // الواجهة تبينه يشتغل بعد done
      }
    );
    run.status = 'completed';
  } catch (err) {
    run.status = 'failed';
    run.error = err.message;
    throw err;
  } finally {
    run.finishedAt = new Date().toISOString();
    save();
  }
  return run;
}

module.exports = { runTeam, parseRoles, TEAM_AGENT_IDS, EDITOR_TIMEOUT_MS, TEAM_MIN_SIZE, TEAM_MAX_SIZE, TEAM_MAX_TURNS, TEAM_HISTORY_LIMIT };
