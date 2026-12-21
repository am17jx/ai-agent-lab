// أدوات الفريق: القائد يضيف أعضاء ومهام، والكل يشوف اللوحة ويراسل ويحدّث مهامه.
// تشتغل داخل السيرفر نفسه (in-process MCP). الغلط من النموذج يرجعله كنص يوضح شنو يصلّح، وما يغيّر شي
const { z } = require('zod');
const { ROLES, NAME_PATTERN, RESERVED } = require('./roles');
const { isCodex } = require('./sdk');
const { cut, str } = require('./toolView');

const LEAD = 'lead';
const BOARD = 'board';
const MAX_TASKS = 60;
const MAX_TEXT = 6000;

const ok = (text) => ({ content: [{ type: 'text', text }] });
const bad = (text) => ({ content: [{ type: 'text', text }], isError: true });

function hasCycle(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map(); // 1 = بنص الزيارة، 2 = خلصت
  const visit = (id) => {
    if (state.has(id)) return state.get(id) === 1;
    state.set(id, 1);
    const loop = (byId.get(id)?.dependsOn ?? []).some(visit);
    state.set(id, 2);
    return loop;
  };
  return tasks.some((t) => visit(t.id));
}

// ---- للكل ----
function listBoard(team) {
  const { goal, members, tasks } = team.data;
  return ok(JSON.stringify({
    goal: cut(goal, 1500),
    members: members.map((m) => ({ name: m.name, role: m.role || undefined, status: team.memberStatus(m), current_task: m.current ?? undefined })),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, owner: t.owner, status: t.status, depends_on: t.dependsOn, result: t.result ? cut(t.result, 600) : undefined })),
  }, null, 1));
}

function sendMessage(team, caller, { to, message }) {
  const text = cut(message.trim(), MAX_TEXT);
  if (!text) return bad('The message is empty.');
  const all = to.trim().toLowerCase() === 'all';
  const target = team.findMember(to);
  if (!all && !target) return bad(`No member called "${to}". Members: ${team.data.members.map((m) => m.name).join(', ')}.`);
  if (target?.name === caller) return bad('That is you.');
  const recipients = all ? team.data.members.filter((m) => m.name !== caller) : [target];
  const mark = team.mark(caller);
  mark.asked = true;
  if (all || mark.replyTo === target.name) mark.replyTo = null;
  if (team.data.status === 'done') team.goOn();
  team.data.reminders = 0;
  team.record({ kind: 'message', from: caller, to: all ? 'all' : target.name, text });
  for (const m of recipients) team.post(m.name, caller, text);
  team.changed();
  const held = recipients.filter((m) => m.held).map((m) => m.name);
  return ok(held.length ? `Sent. The user stopped ${held.join(', ')}, who will see it when the user lets them continue.` : 'Sent.');
}

function updateTask(team, caller, { task_id: id, status, result }) {
  const task = team.task(id);
  if (!task) return bad(`No task ${id}. Call list_board to see the tasks.`);
  if (caller !== LEAD && task.owner !== caller) return bad(`${id} belongs to ${task.owner}. Write to ${task.owner} or to the lead with send_message.`);
  const text = str(result).trim();
  if (caller !== LEAD && !text) return bad(status === 'completed' ? 'Say in "result" what you changed, in which files, and how you checked it.' : 'Say in "result" what you need.');
  // نفس الحالة مرة ثانية: النتيجة تتحدث، وما صار حدث جديد
  if (task.status === status) task.result = cut(text, MAX_TEXT) || task.result;
  else team.setTask(task, status, { result: text, from: caller });
  const owner = team.member(task.owner);
  if (status === 'pending' && owner.current === id && !team.isBusy(owner.name)) owner.current = null;
  team.data.reminders = 0;
  team.changed();
  team.settleSoon(); // مهمة ثانية ممكن كانت تنتظر هاي
  return ok(`${id} is ${status}.`);
}

// ---- للقائد ----
// engine: القائد يختار Claude أو Codex. بدونه، نفس موديل الأعضاء العام
function modelFor(team, engine) {
  const same = isCodex(team.data.settings.memberModel) === (engine === 'codex');
  if (!engine || same) return null;
  return engine === 'codex' ? team.codexModel() : 'default';
}

function addMember(team, { name, role, kind, instructions, engine }) {
  const clean = name.trim();
  const { data } = team;
  if (data.staffed && data.members.length > data.settings.size) return bad('The user picked the members of this team. Give the work to one of them.');
  if (data.members.length > data.settings.size) return bad(`The team is full: the user allowed ${data.settings.size} members besides you. Give the work to one of them.`);
  if (!NAME_PATTERN.test(clean) || RESERVED.has(clean.toLowerCase())) return bad('Use another name: letters, digits, spaces, - and _, up to 24 characters.');
  if (team.findMember(clean)) return bad(`There is already a member called ${clean}.`);
  team.join({ name: clean, kind: kind ?? 'custom', role: cut(role.trim(), 300), instructions: cut(str(instructions).trim(), MAX_TEXT), model: modelFor(team, engine) });
  return ok(`${clean} joined the team and starts when you give it a task.`);
}

function addTasks(team, { tasks }) {
  const { data } = team;
  if (data.tasks.length + tasks.length > MAX_TASKS) return bad(`The board holds at most ${MAX_TASKS} tasks.`);
  // الأرقام معروفة مسبقًا، فالمهمة تقدر تعتمد على وحدة ثانية بنفس الطلب
  const ids = tasks.map((_, i) => `t${data.tasks.length + i + 1}`);
  const known = new Set([...data.tasks.map((t) => t.id), ...ids]);
  const problems = [];
  const created = tasks.map((t, i) => {
    const owner = team.findMember(t.owner);
    if (!owner) problems.push(`${ids[i]}: there is no member called "${t.owner}". Add the member first.`);
    else if (owner.lead) problems.push(`${ids[i]}: the board is for the other members' work, so the owner can't be you.`);
    const dependsOn = [...new Set(t.depends_on ?? [])];
    for (const d of dependsOn) if (!known.has(d)) problems.push(`${ids[i]}: depends_on names "${d}", which doesn't exist. These new tasks would get the ids ${ids.join(', ')}, in order.`);
    return { id: ids[i], title: cut(t.title.trim(), 200), details: cut(t.details.trim(), MAX_TEXT), owner: owner?.name, status: 'pending', dependsOn, result: '', createdAt: team.now() };
  });
  if (!problems.length && hasCycle([...data.tasks, ...created])) problems.push('The dependencies form a loop, so some tasks could never start.');
  if (problems.length) return bad(`Nothing was added.\n${problems.join('\n')}`);
  data.tasks.push(...created);
  for (const t of created) team.record({ kind: 'task', task: t.id, title: t.title, status: 'pending', from: t.owner });
  if (data.status === 'done') team.goOn();
  data.reminders = 0;
  team.changed();
  team.settleSoon();
  return ok(`Added ${created.map((t) => `${t.id} (${t.owner}): ${t.title}`).join('; ')}. Each one starts by itself when it is ready.`);
}

function assignTask(team, { task_id: id, owner }) {
  const task = team.task(id);
  const member = team.findMember(owner);
  if (!task) return bad(`No task ${id}.`);
  if (!member || member.lead) return bad(`No member called "${owner}" can take it.`);
  if (task.status === 'completed') return bad(`${id} is completed. Add a new task for follow-up work.`);
  const before = team.member(task.owner);
  if (before.current === id) {
    if (team.isBusy(before.name)) return bad(`${before.name} is working on ${id} right now. Stop it first with stop_member.`);
    before.current = null;
  }
  task.owner = member.name;
  member.error = null;
  team.setTask(task, 'pending', { from: member.name });
  if (team.data.status === 'done') team.goOn();
  team.data.reminders = 0;
  team.changed();
  team.settleSoon();
  return ok(`${id} belongs to ${member.name} now and starts when ${member.name} is free.`);
}

function stopMember(team, { name, reason }) {
  const m = team.findMember(name);
  if (!m || m.lead) return bad(`No member called "${name}" to stop.`);
  const text = cut(str(reason).trim(), 600);
  const task = m.current && team.task(m.current);
  if (task?.status === 'in_progress') team.setTask(task, 'blocked', { result: text || 'Stopped by the lead.', from: LEAD });
  m.current = null;
  m.inbox = [];
  team.record({ kind: 'stopped', from: m.name, text });
  if (team.isBusy(m.name)) {
    const mark = team.mark(m.name);
    mark.stopping = true;
    team.chats.get(m.name).stop()
      .catch((err) => team.failed(m, err.message))
      .finally(() => {
        mark.stopping = false;
        m.open = false;
        team.changed();
        team.settle();
      });
  }
  team.changed();
  return ok(`${m.name} is stopping.${task ? ` ${task.id} is blocked until you assign it again.` : ''}`);
}

function finishTeam(team, { summary }) {
  const busy = team.data.members.filter((m) => !m.lead && team.isBusy(m.name)).map((m) => m.name);
  if (busy.length) return bad(`Still working: ${busy.join(', ')}. Wait for them by ending your turn, or stop them with stop_member.`);
  team.data.summary = cut(summary.trim(), 12_000);
  team.data.fyi = [];
  team.member(LEAD).inbox = [];
  team.setStatus('done');
  team.changed();
  return ok('The team is finished and the user sees your summary. End your turn with one short closing line.');
}

// سيرفر الأدوات لعضو واحد: الأداة تعرف منو يستدعيها، وكل واحد يشوف أدواته بس
function createTeamServer(sdk, team, caller) {
  const isLead = caller === LEAD;
  const taskId = z.string().describe('Task id, like t1');
  const tool = (name, description, schema, run) => sdk.tool(name, description, schema, async (args) => run(args));
  const tools = [
    tool('list_board', 'Show the team: the goal, the members and what each one is doing, and every task with its status and result.', {}, () => listBoard(team)),
    tool('send_message', 'Write to another member, to "lead", or to "all". It reaches them between their steps, or wakes them if they are idle.', { to: z.string().describe('Member name, "lead" or "all"'), message: z.string() }, (a) => sendMessage(team, caller, a)),
    isLead
      ? tool('update_task', 'Change the status of any task: "pending" puts it back in line for its owner.', { task_id: taskId, status: z.enum(['pending', 'completed', 'blocked']), result: z.string().optional() }, (a) => updateTask(team, caller, a))
      : tool('update_task', 'Report your task: "completed" when it is done and checked, or "blocked" when you can\'t finish it.', { task_id: taskId, status: z.enum(['completed', 'blocked']), result: z.string().describe('What you changed, in which files, and how you checked it; or what you need') }, (a) => updateTask(team, caller, a)),
  ];
  if (isLead) {
    tools.push(
      tool('add_member', 'Add a member to the team. It starts working when you give it a task.', {
        name: z.string().describe('Short name shown on the board'),
        role: z.string().describe('What this member is responsible for, in one line'),
        kind: z.enum(ROLES.map((r) => r.id)).optional().describe('The ready kind it fits, if any'),
        instructions: z.string().optional().describe('Standing instructions: its area, its files, conventions to follow'),
        ...(team.codexModel() && { engine: z.enum(['claude', 'codex']).optional().describe('Which agent runs this member. Leave it out unless the user asked for one') }),
      }, (a) => addMember(team, a)),
      tool('add_tasks', 'Put tasks on the board. New tasks get ids in order (t1, t2, …). A task starts by itself when its owner is free and everything in depends_on is completed.', {
        tasks: z.array(z.object({
          title: z.string().describe('Short title for the board'),
          details: z.string().describe('Everything the owner needs to know: files, expected result, how to check it'),
          owner: z.string().describe('Member name'),
          depends_on: z.array(z.string()).optional().describe('Ids of tasks that must be completed first'),
        })).min(1).max(20),
      }, (a) => addTasks(team, a)),
      tool('assign_task', 'Give an open or blocked task to a member, the same one or another, and put it back in line.', { task_id: taskId, owner: z.string().describe('Member name') }, (a) => assignTask(team, a)),
      tool('stop_member', "Stop a member's current work.", { name: z.string(), reason: z.string().optional() }, (a) => stopMember(team, a)),
      tool('finish_team', 'Finish the job: call it once, when the goal is met or can\'t be met.', { summary: z.string().describe('For the user, in Markdown: what changed, how it was checked, what is left open') }, (a) => finishTeam(team, a))
    );
  }
  return sdk.createSdkMcpServer({ name: 'team', version: '1.0.0', alwaysLoad: true, tools });
}

module.exports = { createTeamServer, hasCycle, LEAD, BOARD };
