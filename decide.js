// يسجّل قرار الموافقة على تنفيذ متوقف ويكمّله.
// الاستخدام: node decide.js <runId> approve|reject ["ملاحظة"]
const { resumeRun } = require('./lib/engine');
const { currentUser } = require('./lib/approval');

const ACTIONS = { approve: 'approved', reject: 'rejected' };
const USAGE = 'الاستخدام: node decide.js <runId> approve|reject ["ملاحظة"]';

const [runId, action, comment = ''] = process.argv.slice(2);

if (!runId || !Object.hasOwn(ACTIONS, action)) {
  console.error(USAGE);
  process.exitCode = 1;
} else {
  // decidedBy = مستخدم نظام التشغيل (مو هوية موثّقة: راجع حدود الأمان بالـ README)
  resumeRun(runId, { decision: ACTIONS[action], comment, decidedBy: currentUser() })
    .then((run) => {
      console.log(`\nالحالة: ${run.status}`);
      if (run.status === 'waiting_approval') {
        console.log(`التنفيذ وصل لموافقة ثانية. للقرار: node decide.js ${run.id} approve|reject ["ملاحظة"]`);
      } else if (run.status === 'rejected') {
        console.log('تم رفض الرد، ولم يُعتمد.');
      }
    })
    .catch((err) => {
      console.error('خطأ:', err.message);
      process.exitCode = 1;
    });
}
