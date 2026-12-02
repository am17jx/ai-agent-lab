// يعرض التنفيذات المتوقفة بانتظار موافقة بشرية.
// الاستخدام: node pending.js
const { listRuns, RUNS_DIR } = require('./lib/runLogger');

const preview = (text, max = 120) => {
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  return s && s.length > max ? `${s.slice(0, max)}…` : s;
};

const { runs, unreadable } = listRuns();
const waiting = runs
  .filter((r) => r.status === 'waiting_approval')
  .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));

if (waiting.length === 0) {
  console.log(`لا توجد تنفيذات بانتظار موافقة (${RUNS_DIR}).`);
} else {
  console.log(`تنفيذات بانتظار موافقة: ${waiting.length}\n`);
  for (const run of waiting) {
    const stepId = run.state?.currentStepId;
    const entry = [...(run.steps ?? [])].reverse().find((s) => s.name === stepId && s.status === 'running');

    console.log(`● ${run.id}`);
    console.log(`  workflow: ${run.workflow}   بدأ: ${run.startedAt}   الخطوة: ${stepId ?? '?'}`);
    if (run.input?.complaint !== undefined) console.log(`  الشكوى: ${preview(run.input.complaint)}`);
    for (const [key, value] of Object.entries(entry?.input ?? {})) {
      console.log(`  ${key}: ${preview(value, 300)}`);
    }
    if (!run.definition || !run.state) {
      console.log('  ⚠️ سجل قديم بدون حالة محفوظة: ما يمكن استئنافه');
    } else {
      console.log(`  للقرار: node decide.js ${run.id} approve|reject ["ملاحظة"]`);
    }
    console.log();
  }
}

if (unreadable > 0) {
  console.log(`⚠️ ${unreadable} ملف سجل ما انقرأ (تالف؟) وتم تجاهله.`);
}
