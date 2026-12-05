const { runWorkflow } = require('./lib/engine');
const { loadWorkflow, listWorkflows } = require('./lib/workflows');
const { requestApproval } = require('./lib/approval');

// الاستخدام: node index.js <workflowId> '<المدخلات JSON>' [--no-wait]
//   مثال: node index.js complaint '{"complaint": "انسحب مني المبلغ مرتين"}'
//   --no-wait: ما يسأل بالترمينال؛ التنفيذ يتوقف عند الموافقة، ويكمل بـ: node decide.js <runId> approve|reject --hash <البصمة من pending.js>
const args = process.argv.slice(2);
const noWait = args.includes('--no-wait');
const [workflowId, inputsJson] = args.filter((a) => !a.startsWith('--'));

// الاستخدام، مع الـ workflows الموجودة وحقولها
function usage() {
  const lines = listWorkflows().map((w) => {
    const fields = Object.entries(w.inputs).map(([key, spec]) => `${key}${spec.required ? '' : ' (اختياري)'}`);
    return `  ${w.id}: ${w.name}\n    الحقول: ${fields.join('، ')}`;
  });
  return `الاستخدام: node index.js <workflowId> '<المدخلات JSON>' [--no-wait]\nمثال: node index.js complaint '{"complaint": "انسحب مني المبلغ مرتين"}'\n\nالـ workflows:\n${lines.join('\n')}`;
}

function main() {
  if (!workflowId || inputsJson === undefined) {
    console.error(usage());
    process.exitCode = 1;
    return;
  }

  let inputs;
  try {
    inputs = JSON.parse(inputsJson);
  } catch {
    console.error(`المدخلات لازم تكون JSON صالح، مثل '{"complaint": "..."}'. وصل: ${inputsJson}`);
    process.exitCode = 1;
    return;
  }

  // loadWorkflow يرمي إذا الـ workflow غير موجود، والمحرك يرمي إذا المدخلات ما تطابق inputs
  Promise.resolve()
    .then(() => runWorkflow(loadWorkflow(workflowId), inputs, noWait ? {} : { approve: requestApproval }))
    .then((run) => {
      if (run.status === 'waiting_approval') {
        console.log(`للعرض (مع البصمة): node pending.js\nللقرار: node decide.js ${run.id} approve|reject --hash <البصمة> ["ملاحظة"]`);
      }
      // الرفض البشري قرار طبيعي وليس خطأ: exitCode يبقى 0
      if (run.status === 'rejected') {
        console.log('\nتم رفض النتيجة من الموافق البشري، ولم تُعتمد.');
      }
    })
    .catch((err) => {
      console.error('خطأ:', err.message);
      process.exitCode = 1;
    });
}

main();
