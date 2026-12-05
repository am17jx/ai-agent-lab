// يعرض التنفيذات المتوقفة بانتظار موافقة بشرية، مع بصمة الرد اللي يطلبها decide.js.
// الاستخدام: node pending.js
const { listRuns, RUNS_DIR } = require('./lib/runLogger');
const { pendingApproval } = require('./lib/engine');

const preview = (text, max = 120) => {
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  return s && s.length > max ? `${s.slice(0, max)}…` : s;
};
const asText = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

const { runs, unreadable } = listRuns();
const waiting = runs
  .filter((r) => r.status === 'waiting_approval')
  .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));

if (waiting.length === 0) {
  console.log(`لا توجد تنفيذات بانتظار موافقة (${RUNS_DIR}).`);
} else {
  console.log(`تنفيذات بانتظار موافقة: ${waiting.length}\n`);
  for (const run of waiting) {
    console.log(`● ${run.id}`);
    console.log(`  workflow: ${run.workflow}   بدأ: ${run.startedAt}   الخطوة: ${run.state?.currentStepId ?? '?'}`);
    for (const [key, value] of Object.entries(run.input ?? {})) console.log(`  ${key}: ${preview(value)}`);

    if (!run.definition || !run.state) {
      console.log('  ⚠️ سجل قديم بدون حالة محفوظة: ما يمكن استئنافه');
    } else {
      let approval;
      try {
        approval = pendingApproval(run);
      } catch (err) {
        console.log(`  ⚠️ ${err.message}`);
      }
      if (approval) {
        // اللي ينطلب عليه القرار ينعرض كامل بدون قص: البصمة تغطي النص كله
        for (const [key, value] of Object.entries(approval.inputs)) {
          console.log(`  ${key}: ${asText(value)}`);
        }
        console.log(`  البصمة: ${approval.hash}`);
        console.log(`  للقرار: node decide.js ${run.id} approve|reject --hash ${approval.hash} ["ملاحظة"]`);
      }
    }
    console.log();
  }
}

if (unreadable > 0) {
  console.log(`⚠️ ${unreadable} ملف سجل ما انقرأ (تالف؟) وتم تجاهله.`);
}
