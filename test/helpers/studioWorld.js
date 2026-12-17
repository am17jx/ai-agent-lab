// عالم كامل صغير للاختبارات: مجلد مشروع مؤقت، ومكان حفظ مؤقت، و SDK وهمي، وكل وحدات الاستوديو مربوطة سوا
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProjects } = require('../../lib/studio/projects');
const { createChats } = require('../../lib/studio/chats');
const { createTeams } = require('../../lib/studio/teams');
const { Hub } = require('../../lib/studio/hub');
const { createFakeSdk } = require('./fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-world-')));
const worlds = [];

function makeWorld({ name = 'app', sdk = createFakeSdk(), home = fs.mkdtempSync(path.join(tmp, 'home-')), ...options } = {}) {
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  const projects = createProjects({ home, userHome, claudeConfigDir: userHome });
  const folder = path.join(fs.mkdtempSync(path.join(tmp, 'p-')), name);
  fs.mkdirSync(folder);
  const project = projects.open(folder);
  const published = [];
  const hub = new Hub({ flushMs: 1 });
  const publish = hub.publish.bind(hub);
  hub.publish = (topic, op) => {
    published.push({ topic, op });
    publish(topic, op);
  };
  const loadSdk = async () => sdk;
  let teams;
  const chats = createChats({ loadSdk, projects, hub, idleMs: 0, isTeamSession: (id) => teams.isTeamSession(id), ...options });
  teams = createTeams({ loadSdk, projects, chats, hub, home, idleMs: 0, leadDelay: 5, ...options });
  const world = { sdk, projects, project, folder, hub, chats, teams, home, published };
  worlds.push(world);
  return world;
}

async function cleanup() {
  for (const w of worlds) await Promise.all([w.chats.closeAll(), w.teams.closeAll()]);
  fs.rmSync(tmp, { recursive: true, force: true });
}

module.exports = { makeWorld, cleanup, tmp };
