// فرق كل المشاريع: إنشاء وحفظ وقائمة. كل فريق ملف JSON واحد بمجلد .agent-lab/teams/، وكلام كل عضو محفوظ بجلسته
const fs = require('fs');
const path = require('path');
const { fail } = require('./errors');
const { Chat, checkSettings } = require('./chat');
const { chatTopic, ID_PATTERN } = require('./chats');
const { cleanLimits } = require('./info');
const { tr } = require('./language');
const { isSaved } = require('./sdk');
const { STUDIO_HOME, readJson, writeJson } = require('./store');
const { Team, newTeam } = require('./team');
const { checkStaff } = require('./roles');
const { cut } = require('./toolView');
const { checkBudget } = require('./usage');

const MAX_GOAL = 20_000;
const MAX_MEMBERS = 5;
const SAVE_DELAY = 300;
const LIMITS_FRESH = 10 * 60_000; // نسبة أقدم من هذا ما تنفع كبداية لعدّ الفريق
const TEAM_MODES = ['default', 'acceptEdits', 'auto', 'bypassPermissions']; // وضع الخطة ما إله معنى بفريق
const DEFAULT_TEAM = { model: 'default', memberModel: 'default', effort: null, mode: 'acceptEdits', size: 3, budget: null };

const teamTopic = (projectId, id) => `team:${projectId}:${id}`;

function checkTeamSettings(current, changes = {}) {
  const { model, effort, mode } = checkSettings(current, { model: changes.model, effort: changes.effort, mode: changes.mode });
  const { model: memberModel } = checkSettings({ model: current.memberModel }, { model: changes.memberModel });
  const size = changes.size ?? current.size;
  if (!TEAM_MODES.includes(mode)) throw fail('INVALID_INPUT', tr(`وضع الفريق لازم يكون واحد من: ${TEAM_MODES.join(', ')}`, `The team mode must be one of: ${TEAM_MODES.join(', ')}`));
  if (!Number.isInteger(size) || size < 1 || size > MAX_MEMBERS) throw fail('INVALID_INPUT', tr(`عدد الأعضاء لازم يكون من 1 إلى ${MAX_MEMBERS}`, `The number of members must be 1 to ${MAX_MEMBERS}`));
  const budget = changes.budget === undefined ? current.budget ?? null : checkBudget(changes.budget);
  return { model, memberModel, effort, mode, size, budget };
}

const looksLikeTeam = (data, id) => data?.id === id && typeof data.projectId === 'string' && Array.isArray(data.members) && Array.isArray(data.tasks) && Array.isArray(data.log);

function createTeams({ loadSdk, projects, chats, hub, home = STUDIO_HOME, env, idleMs, leadDelay, log = () => {}, now = Date.now, onLimits = () => {}, limits = () => null, codexModel, extraFor, onTurn = () => {}, onStatus = () => {}, copies }) {
  const dir = path.join(home, 'teams');
  const fileOf = (id) => path.join(dir, `${id}.json`);
  const open = new Map(); // رقم الفريق ← Team
  const dirty = new Set();
  let records; // رقم الفريق ← السجل المحفوظ
  let saveTimer;

  function all() {
    if (records) return records;
    records = new Map();
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    for (const name of names) {
      const id = name.replace(/\.json$/, '');
      if (!name.endsWith('.json') || !ID_PATTERN.test(id)) continue;
      const data = readJson(fileOf(id), null);
      if (!looksLikeTeam(data, id)) continue;
      // كان شغال لما طفى السيرفر: ما يرجع لوحده، المستخدم يقرر
      if (data.status === 'running') Object.assign(data, { status: 'paused', reason: { code: 'restarted' } });
      records.set(id, data);
    }
    return records;
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    for (const id of dirty) {
      dirty.delete(id);
      if (!records.has(id)) continue;
      try {
        writeJson(fileOf(id), records.get(id));
      } catch (err) {
        log(`Team ${id} was not saved: ${err.message}`);
      }
    }
  }

  function save(data) {
    dirty.add(data.id);
    saveTimer ??= setTimeout(saveNow, SAVE_DELAY);
  }

  function summary(data) {
    const team = open.get(data.id);
    return {
      id: data.id,
      projectId: data.projectId,
      goal: cut(data.goal, 200),
      status: data.status,
      reason: data.reason,
      copy: copies?.idOf(data.id) ?? null,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      members: data.members.length - 1,
      tasks: data.tasks.length,
      done: data.tasks.filter((t) => t.status === 'completed').length,
      working: team?.anyBusy() ?? false,
      waiting: team ? [...team.chats.values()].reduce((n, c) => n + c.state.requests.length, 0) : 0,
    };
  }

  const folderOf = (project, id) => copies?.folderOf(project, id) ?? project.path;

  const freshLimits = (engine) => {
    const known = limits(engine);
    return known && now() - known.at < LIMITS_FRESH ? known : null;
  };

  function build(data) {
    const original = projects.get(data.projectId);
    const project = { ...original, path: folderOf(original, data.id) };
    let lastSummary = '';
    let lastStatus = data.status;
    const team = new Team({
      data,
      extra: extraFor && ((member) => extraFor(project.id, data, member)),
      limits: freshLimits,
      codexModel,
      loadSdk,
      now,
      leadDelay,
      save,
      publish: (state) => {
        hub.publish(teamTopic(project.id, data.id), { op: 'state', state });
        const next = summary(data);
        const key = JSON.stringify({ ...next, updatedAt: 0 });
        if (key !== lastSummary) hub.publish('app', { op: 'team', team: next });
        lastSummary = key;
        if (data.status !== lastStatus) {
          lastStatus = data.status;
          onStatus(data);
        }
      },
      makeChat: (options) => {
        const chat = new Chat({
          ...options,
          onTurn: (turn) => {
            options.onTurn(turn);
            onTurn(project.id);
          },
          project,
          loadSdk,
          env,
          idleMs,
          log,
          now,
          trust: () => chats.trustFor(project.id, data.id),
          emit: (op) => hub.publish(chatTopic(project.id, options.id), op),
          onRules: (rules) => chats.addRules(project.id, rules),
          onFiles: () => hub.publish('app', { op: 'files', projectId: project.id }),
        });
        chat.onLimits = (raw) => {
          onLimits(raw);
          team.sawLimits(cleanLimits(raw, now()));
        };
        return chat;
      },
    });
    open.set(data.id, team);
    return team;
  }

  function get(projectId, teamId) {
    const data = typeof teamId === 'string' && ID_PATTERN.test(teamId) ? all().get(teamId) : undefined;
    if (!data || data.projectId !== projectId) throw fail('TEAM_NOT_FOUND', tr('الفريق مو موجود', "The team doesn't exist"));
    return open.get(teamId) ?? build(data);
  }

  // فريقين على نفس الملفات بنفس الوقت يخربون شغل بعض. كل واحد بنسخته ما يتعارضون
  function checkFree(projectId, except, copy = except && copies?.ofSession(except.data.id)?.id) {
    for (const team of open.values()) {
      if (team !== except && team.data.projectId === projectId && copies?.ofSession(team.data.id)?.id === copy && (team.data.status === 'running' || team.anyBusy())) throw fail('NOT_READY', tr('في فريق ثاني يشتغل بهذا المشروع. انتظره أو وقّفه أول', 'Another team is working in this project. Wait for it or stop it first'));
    }
  }

  return {
    get,
    defaults: DEFAULT_TEAM,

    // staff: 'auto' أو قائمة موظفين (checkStaff). العدد وقتها هو عددهم
    async create(projectId, { goal, settings, staff, isolated = false } = {}) {
      const project = projects.get(projectId);
      const text = typeof goal === 'string' ? goal.trim() : '';
      if (!text || text.length > MAX_GOAL) throw fail('INVALID_INPUT', tr(`اكتب هدف الفريق (لحد ${MAX_GOAL} حرف)`, `Write the team's goal (up to ${MAX_GOAL} characters)`));
      const people = checkStaff(staff);
      const checked = checkTeamSettings(DEFAULT_TEAM, { ...settings, ...(people && { size: people.length }) });
      if (!isolated) checkFree(projectId);
      const copy = isolated ? await copies.create(projectId) : null;
      const data = newTeam({ projectId: project.id, goal: text, settings: checked, staff: people, now });
      all().set(data.id, data);
      if (copy) copies.attach(copy, data.id);
      const team = build(data);
      for (const known of team.allLimits()) team.sawLimits(known);
      try {
        await team.begin();
      } catch (err) {
        await team.closeAll();
        open.delete(data.id);
        all().delete(data.id);
        fs.rmSync(fileOf(data.id), { force: true });
        await copies?.tidy(data.id);
        throw err;
      }
      return team;
    },

    opened: () => [...open.values()],

    list: (projectId) => [...all().values()].filter((d) => d.projectId === projectId).sort((a, b) => b.createdAt - a.createdAt).map(summary),

    async userMessage(projectId, teamId, memberId, message) {
      const team = get(projectId, teamId);
      checkFree(projectId, team);
      await team.userMessage(memberId, message);
    },

    resume(projectId, teamId) {
      const team = get(projectId, teamId);
      checkFree(projectId, team);
      team.resume();
    },

    async configure(projectId, teamId, changes) {
      const team = get(projectId, teamId);
      await team.configure(checkTeamSettings(team.data.settings, changes));
    },

    // يحذف الفريق ومحادثات أعضائه. ملفات المشروع ما تتأثر
    async remove(projectId, teamId) {
      const team = get(projectId, teamId);
      if (team.anyBusy()) throw fail('NOT_READY', tr('وقّف الفريق قبل ما تحذفه', 'Stop the team before you delete it'));
      await team.closeAll();
      open.delete(teamId);
      all().delete(teamId);
      fs.rmSync(fileOf(teamId), { force: true });
      const sdk = await loadSdk();
      const projectPath = folderOf(projects.get(projectId), teamId);
      for (const m of team.data.members) {
        if (await isSaved(sdk, m.id, projectPath)) await sdk.deleteSession(m.id, { dir: projectPath });
      }
      await copies?.tidy(teamId);
      hub.publish('app', { op: 'team_removed', projectId, teamId });
    },

    // محادثة عضو، لقناة التحديث. undefined: الرقم مو لعضو بفريق
    findChat(projectId, chatId) {
      for (const data of all().values()) {
        if (data.projectId !== projectId) continue;
        const member = data.members.find((m) => m.id === chatId);
        if (member) return get(projectId, data.id).chat(member.name);
      }
      return undefined;
    },

    // لكل جلسة عضو: منو هو وبأي فريق (للصرف)
    sessions(projectId) {
      const out = new Map();
      for (const data of all().values()) {
        if (data.projectId !== projectId) continue;
        for (const m of data.members) out.set(m.id, { kind: 'team', team: data.id, title: cut(data.goal, 200), role: m.lead ? 'lead' : m.kind || 'custom' });
      }
      return out;
    },

    isBusy: (id) => open.has(id) && (open.get(id).data.status === 'running' || open.get(id).anyBusy()),
    close: (id) => open.get(id)?.closeAll(),

    isTeamSession(id) {
      for (const data of all().values()) if (data.members.some((m) => m.id === id)) return true;
      return false;
    },

    // الشغالة أو اللي تنتظر المستخدم، بكل المشاريع
    active: () => [...open.values()].map((t) => summary(t.data)).filter((t) => t.status === 'running' || t.working || t.waiting),

    async closeProject(projectId) {
      for (const [id, team] of open) {
        if (team.data.projectId !== projectId) continue;
        if (team.data.status === 'running') team.setStatus('stopped', { code: 'user' });
        await team.closeAll();
        save(team.data);
        open.delete(id);
      }
    },

    // السيرفر يطفي: نحفظ ونسد العمليات. الفريق الشغال يرجع «متوقف مؤقتًا» بالتشغيل الجاي
    kill() {
      if (records) saveNow();
      for (const team of open.values()) for (const chat of team.chats.values()) chat.kill();
    },

    async closeAll() {
      await Promise.all([...open.values()].map((t) => t.closeAll()));
      if (records) saveNow();
    },
  };
}

module.exports = { createTeams, checkTeamSettings, teamTopic, DEFAULT_TEAM, TEAM_MODES, MAX_MEMBERS };
