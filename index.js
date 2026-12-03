const path = require('path');
const { runWorkflow } = require('./lib/engine');
const { requestApproval } = require('./lib/approval');

// الاستخدام: node index.js ["نص الشكوى"] [--no-wait]
//   --no-wait: ما يسأل بالترمينال؛ التنفيذ يتوقف عند الموافقة، ويكمل بـ: node decide.js <runId> approve|reject --hash <البصمة من pending.js>
const args = process.argv.slice(2);
const noWait = args.includes('--no-wait');
const complaintArg = args.find((a) => !a.startsWith('--'));

const workflowPath = path.join(__dirname, 'workflow.json');
const initialInput = {
  complaint: complaintArg || 'انسحب مني المبلغ مرتين على الطلب رقم 10234، وأريد استرجاع المبلغ',
};

runWorkflow(workflowPath, initialInput, noWait ? {} : { approve: requestApproval })
  .then((run) => {
    if (run.status === 'waiting_approval') {
      console.log(`للعرض (مع بصمة الرد): node pending.js\nللقرار: node decide.js ${run.id} approve|reject --hash <البصمة> ["ملاحظة"]`);
    }
    // الرفض البشري قرار طبيعي وليس خطأ: exitCode يبقى 0
    if (run.status === 'rejected') {
      console.log('\nتم رفض الرد من الموافق البشري، ولم يُعتمد.');
    }
  })
  .catch(err => {
    console.error('خطأ:', err.message);
    process.exitCode = 1;
  });
