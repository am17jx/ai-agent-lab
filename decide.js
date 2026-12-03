// يسجّل قرار الموافقة على تنفيذ متوقف ويكمّله.
// الاستخدام: node decide.js <runId> approve|reject --hash <البصمة> ["ملاحظة"]
//   البصمة تنطبع مع الرد بـ node pending.js. إذا الرد تغيّر من وقت العرض، القرار يُرفض ويبقى التنفيذ بانتظار موافقة
const { resumeRun } = require('./lib/engine');
const { currentUser } = require('./lib/approval');

const ACTIONS = { approve: 'approved', reject: 'rejected' };
const USAGE = 'الاستخدام: node decide.js <runId> approve|reject --hash <البصمة> ["ملاحظة"]\n(البصمة تنطبع مع الرد بـ node pending.js)';

const args = process.argv.slice(2);
const hashAt = args.indexOf('--hash');
const hash = hashAt === -1 ? undefined : args[hashAt + 1];
const positional = hashAt === -1 ? args : args.filter((_, i) => i !== hashAt && i !== hashAt + 1);
const [runId, action, comment = ''] = positional;

if (!runId || !Object.hasOwn(ACTIONS, action) || !hash) {
  console.error(USAGE);
  process.exitCode = 1;
} else {
  // decidedBy = مستخدم نظام التشغيل (مو هوية موثّقة: راجع حدود الأمان بالـ README)
  resumeRun(runId, { decision: ACTIONS[action], hash, comment, decidedBy: currentUser() })
    .then((run) => {
      console.log(`\nالحالة: ${run.status}`);
      if (run.status === 'waiting_approval') {
        console.log('التنفيذ وصل لموافقة ثانية. اعرض الرد الجديد وبصمته بـ: node pending.js');
      } else if (run.status === 'rejected') {
        console.log('تم رفض الرد، ولم يُعتمد.');
      }
    })
    .catch((err) => {
      console.error('خطأ:', err.message);
      process.exitCode = 1;
    });
}
