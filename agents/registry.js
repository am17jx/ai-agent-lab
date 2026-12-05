const fs = require('fs');
const path = require('path');
const { askClaude } = require('../lib/askClaude');
const { runConfiguredAgent } = require('../lib/configuredAgent');

// كل Agent ملف إعدادات بـ agents/config/<id>.json، وكلهم يشتغلون بنفس الكود (runConfiguredAgent).
// إضافة Agent = ملف إعدادات جديد، بدون كود.
const CONFIG_DIR = path.join(__dirname, 'config');

const agents = {};
const configs = []; // الإعدادات نفسها، لشاشة بناء الـ workflow (GET /api/agents)
for (const file of fs.readdirSync(CONFIG_DIR).filter((f) => f.endsWith('.json'))) {
  const config = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, file), 'utf8'));
  agents[config.id] = (inputs) => runConfiguredAgent(config, inputs, { askClaude });
  configs.push(config);
}

module.exports = { agents, configs };
