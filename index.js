const path = require('path');
const { runWorkflow } = require('./lib/engine');
const { requestApproval } = require('./lib/approval');

const workflowPath = path.join(__dirname, 'workflow.json');
const initialInput = {
  complaint: 'انسحب مني المبلغ مرتين على نفس الطلب، وأريد استرجاع المبلغ',
};

runWorkflow(workflowPath, initialInput, { approve: requestApproval })
  .then((run) => {
    // الرفض البشري قرار طبيعي وليس خطأ: exitCode يبقى 0
    if (run.status === 'rejected') {
      console.log('\nتم رفض الرد من الموافق البشري، ولم يُعتمد.');
    }
  })
  .catch(err => {
    console.error('خطأ:', err.message);
    process.exitCode = 1;
  });
