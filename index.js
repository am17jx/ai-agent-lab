const path = require('path');
const { runWorkflow } = require('./lib/engine');

const workflowPath = path.join(__dirname, 'workflow.json');
const initialInput = {
  complaint: 'انسحب مني المبلغ مرتين على نفس الطلب، وأريد استرجاع المبلغ',
};

runWorkflow(workflowPath, initialInput)
  .catch(err => {
    console.error('خطأ:', err.message);
    process.exitCode = 1;
  });
