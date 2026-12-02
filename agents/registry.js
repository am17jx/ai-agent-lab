const { classifierAgent } = require('./classifierAgent');
const { responderAgent } = require('./responderAgent');

const agents = {
  classifier: (inputs) => classifierAgent(inputs.complaint),
  responder: (inputs) => responderAgent(inputs.complaint, inputs.classification),
};

module.exports = { agents };
