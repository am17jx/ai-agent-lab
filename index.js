const { runComplaintWorkflow } = require('./workflow');

const complaint = 'انسحب مني المبلغ مرتين على نفس الطلب، وأريد استرجاع المبلغ';

runComplaintWorkflow(complaint)
  .catch(err => {
    console.error('خطأ:', err.message);
    process.exitCode = 1;
  });
