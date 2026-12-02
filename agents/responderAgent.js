const { askClaude } = require('../lib/askClaude');
const { parseJson } = require('../lib/parseJson');
const { buildResponderPrompt } = require('./responderPrompt');

async function responderAgent(complaint, classification, feedback = null, order = null) {
  const prompt = buildResponderPrompt(complaint, classification, feedback, order);
  const raw = await askClaude(prompt);
  return parseJson(raw, ['reply']);
}

module.exports = { responderAgent };
