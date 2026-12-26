// الاستوديو كامل: يربط الوحدات ببعضها ويرجع router جاهز. الإنشاء ما يقرا ولا يكتب ولا يشغّل شي،
// كلشي يصير عند أول طلب. الاختبارات تمرر loadSdk وهمي ومجلدات مؤقتة
const path = require('path');
const { fail } = require('./errors');
const { Hub } = require('./hub');
const { createProjects } = require('./projects');
const { createChats } = require('./chats');
const { createTeams } = require('./teams');
const { createInfo } = require('./info');
const { tr } = require('./language');
const { createIssues } = require('./issues');
const { createNotes } = require('./notes');
const { createIssueServer, ISSUES_PROMPT } = require('./issueTools');
const { createChecks } = require('./checks');
const { createRunner } = require('./runner');
const { createPreviews } = require('./preview');
const { createLedger } = require('./ledger');
const { createCopies, COPY_PROMPT, COPIES_HOME } = require('./copies');
const { createCopyTests } = require('./copyTests');
const { createVerifier } = require('./verify');
const { createSpeech } = require('./speech');
const { createSkills } = require('./skills');
const { createReports } = require('./reports');
const { createRouter } = require('./routes');
const { STUDIO_HOME, readJson, writeJson } = require('./store');
const { loadSdk: realSdk, isCodex } = require('./sdk');
const { withCodex } = require('./codex');

// codexCommand: شلون ينفتح Codex، مثل ['codex']. ما يشتغل إلا إذا المستخدم فعّل الربط (setCodex)
function createStudio({ home = STUDIO_HOME, loadSdk: loadClaude = realSdk, codexCommand = null, userHome, claudeConfigDir, env, log, idleMs, leadDelay, copiesHome = COPIES_HOME, speech = createSpeech({ log }) } = {}) {
  const settingsFile = path.join(home, 'settings.json');
  let settings = readJson(settingsFile, {}) ?? {};
  const codexOn = () => codexCommand !== null && settings.codex === true;
  const usable = (model) => (isCodex(model) && !codexOn() ? 'default' : model);
  const loadSdk = codexCommand ? withCodex(loadClaude, { home, command: codexCommand, env, isOn: codexOn }) : loadClaude;
  const hub = new Hub();
  const projects = createProjects({ home, userHome, claudeConfigDir, isHidden: (p) => copies.isCopyPath(p) });
  const info = createInfo({ loadSdk, env, cwd: home, hub }); // مجلد محايد: ما تنقرا إعدادات أي مشروع
  const issues = createIssues({ home, hub, log });
  const notes = createNotes({ home, hub, log });
  const reports = createReports({ home, projects, issues, hub, log });
  const skills = createSkills({ projects, hub, userHome, ...(claudeConfigDir && { claudeHome: claudeConfigDir }) });
  let chats;
  let teams;
  let checks;
  const copies = createCopies({
    home,
    root: copiesHome,
    hub,
    projects,
    log,
    isHelper: (pid, id) => checks.isVerify(pid, id),
    isBusy: (copy) => copy.sessions.some((id) => chats.isBusy(id) || teams.isBusy(id)),
    closeSessions(copy) {
      runner.closeCopy(copy.id);
      copyTests.forget(copy.id);
      return Promise.all(copy.sessions.flatMap((id) => [chats.close(id), teams.close(id)]));
    },
  });
  const runner = createRunner({ projects, issues, hub, copies });
  const copyTests = createCopyTests({ projects, copies, runner, hub });

  // قائمة المشاكل لكل جلسة بالمشروع. للفحص تعليماته وأدواته هو
  const withIssues = (projectId, source, { append = ISSUES_PROMPT, disallowedTools, onReport, servers } = {}) => ({
    append: copies.ofSession(source.id) ? `${append}\n\n${COPY_PROMPT}` : append,
    disallowedTools,
    mcpServers: async () => (servers
      ? servers(await loadSdk())
      : { issues: createIssueServer(await loadSdk(), { issues, projectId, source, onReport, claim: (id, note) => verifier.claim(projectId, id, note, source) }) }),
  });
  const spent = (projectId) => hub.publish('app', { op: 'usage', projectId });

  const shared = { loadSdk, projects, hub, env, log, idleMs, onLimits: (raw) => info.onLimits(raw), limits: (engine) => info.limits(engine), codexModel: () => info.codexModel(), usable, copies, skillsFor: skills.forSession };
  chats = createChats({
    ...shared,
    isTeamSession: (id) => teams.isTeamSession(id),
    checkOf: (pid, id) => checks.checkOf(pid, id),
    extraFor(pid, id) {
      const check = checks.setup(pid, id);
      return withIssues(pid, check?.source ?? { type: 'chat', id }, check ?? {});
    },
    onTurn(chat, turn) {
      checks.turnEnded(chat, turn);
      issues.release(chat.project.id, chat.id);
      verifier.workEnded(chat.project.id, chat.id, turn);
      spent(chat.project.id);
    },
  });
  checks = createChecks({ home, hub, chats, issues, reports, log });
  const verifier = createVerifier({ issues, checks, copies, copyTests, usable, log });
  teams = createTeams({
    ...shared,
    chats,
    home,
    leadDelay,
    extraFor: (pid, data, member) => withIssues(pid, { type: 'team', id: data.id, by: member.name }),
    onTurn: spent,
    onStatus(data) {
      if (data.status === 'running') return;
      issues.release(data.projectId, data.id);
      verifier.workEnded(data.projectId, data.id, { stopped: data.status !== 'done' });
    },
  });
  const previews = createPreviews({ issues, hub });
  const ledger = createLedger({
    projects,
    codexHome: path.join(home, 'codex'),
    foldersOf: (pid) => copies.foldersOf(pid),
    ...(claudeConfigDir && { claudeHome: claudeConfigDir }),
    about: (pid) => new Map([...teams.sessions(pid), ...checks.sessions(pid)]),
    titles: async (pid) => new Map((await chats.list(pid)).map((c) => [c.id, c.title])),
  });

  // خانة ربط Codex. التشغيل يفحص إذا هو منصّب ومسجّل، والإطفاء يسد كل عملياته
  async function setCodex(on) {
    if (typeof on !== 'boolean') throw fail('INVALID_INPUT', tr('القيمة لازم تكون true أو false', 'The value must be true or false'));
    const members = teams.opened().flatMap((team) => [...team.chats.values()]);
    const used = [...chats.opened(), ...members].filter((c) => c.engine === 'codex');
    const running = teams.opened().some((t) => t.data.status === 'running' && t.data.members.some((m) => isCodex(t.modelOf(m))));
    if (!on && (running || used.some((c) => c.busy))) throw fail('NOT_READY', tr('Codex يشتغل هسه. وقّفه أو انتظره يخلص، وبعدها اطفيه', "Codex is working right now. Stop it or wait for it to finish, then turn it off"));
    settings = { ...settings, codex: on };
    writeJson(settingsFile, settings);
    if (!on) {
      await Promise.all(used.map((c) => c.close()));
      // محادثة مفتوحة وبعدها ما بدت: ترجع لـ Claude
      await Promise.all(chats.opened().filter((c) => c.engine === 'codex' && !c.exists).map((c) => c.configure({ model: 'default' })));
    }
    const link = await info.codex({ fresh: true });
    hub.publish('app', { op: 'info' });
    return link;
  }

  return {
    hub,
    setCodex,
    projects,
    chats,
    teams,
    info,
    issues,
    notes,
    checks,
    runner,
    previews,
    copies,
    router: createRouter({ hub, projects, chats, teams, copies, info, issues, notes, checks, verifier, runner, copyTests, previews, ledger, speech, skills, reports, loadSdk, setCodex }),
    // قبل ما يطفي السيرفر: حفظ الفرق والمشاكل، وسد كل العمليات اللي فتحناها
    kill() {
      teams.kill();
      chats.kill();
      issues.close();
      notes.close();
      runner.kill();
      speech.kill();
    },
    async closeAll() {
      runner.kill();
      speech.kill();
      await Promise.all([chats.closeAll(), teams.closeAll(), previews.closeAll()]);
      issues.close();
      notes.close();
    },
  };
}

module.exports = { createStudio };
