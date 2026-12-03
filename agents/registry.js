const path = require('path');
const { askClaude } = require('../lib/askClaude');
const { loadAgentConfigs, runConfiguredAgent } = require('../lib/configuredAgent');

// كل Agent ملف إعدادات بـ agents/config/<id>.json، وكلهم يشتغلون بنفس الكود (runConfiguredAgent).
// إضافة Agent = ملف إعدادات جديد، بدون كود.
//
// كل Agent دالة (inputs) => output، وعليها config حتى validateWorkflow يتحقق منها قبل التشغيل.
const configs = loadAgentConfigs(path.join(__dirname, 'config'));

const agents = Object.fromEntries(
  Object.entries(configs).map(([id, config]) => [
    id,
    Object.assign((inputs) => runConfiguredAgent(config, inputs, { askClaude }), { config }),
  ])
);

module.exports = { agents };
