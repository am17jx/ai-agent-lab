const { classifierAgent } = require('./classifierAgent');
const { responderAgent } = require('./responderAgent');
const { reviewerAgent } = require('./reviewerAgent');

const agents = {
  classifier: (inputs) => classifierAgent(inputs.complaint),
  responder: (inputs) =>
    responderAgent(inputs.complaint, inputs.classification, inputs.feedback, inputs.order),
  reviewer: (inputs) => reviewerAgent(inputs.complaint, inputs.reply),
};

module.exports = { agents };
