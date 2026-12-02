const { classifierAgent } = require('./agents/classifierAgent');
const { responderAgent } = require('./agents/responderAgent');
const { createRun, runStep, saveRun } = require('./lib/runLogger');

async function runComplaintWorkflow(complaint) {
  const run = createRun('complaint-workflow', { complaint });

  try {
    console.log('الخطوة ١: تصنيف الشكوى...');
    const classification = await runStep(
      run, 'classifier', { complaint },
      () => classifierAgent(complaint)
    );
    console.log(classification);

    console.log('\nالخطوة ٢: كتابة الرد...');
    const response = await runStep(
      run, 'responder', { complaint, classification },
      () => responderAgent(complaint, classification)
    );
    console.log(response);

    run.status = 'completed';
    run.output = response;
  } catch (err) {
    run.status = 'failed';
    run.error = err.message;
    throw err;
  } finally {
    run.finishedAt = new Date().toISOString();
    const file = saveRun(run);
    console.log(`\nسجل التنفيذ محفوظ في: ${file}`);
  }

  return run;
}

module.exports = { runComplaintWorkflow };
