const os = require('os');
const readline = require('readline');

// اسم مستخدم نظام التشغيل اللي شغّل الترمينال. مو هوية موثّقة (الهوية الحقيقية تحتاج تسجيل دخول)،
// بس أحسن من لا شي، ويبقى بالسجل جاهز لما تصير واجهة بتسجيل دخول.
function currentUser() {
  try {
    return os.userInfo().username || null;
  } catch {
    return null; // بعض البيئات (مثل containers) ما بيها مستخدم معرّف
  }
}

// دالة الموافقة البشرية عبر الترمينال. تُمرَّر للمحرك: runWorkflow(path, input, { approve: requestApproval })
// ترجع { decision: 'approved' | 'rejected', comment, decidedBy }
async function requestApproval(input) {
  console.log('\n=== مطلوب موافقة بشرية ===');
  console.log(typeof input === 'string' ? input : JSON.stringify(input, null, 2));
  console.log('==========================');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const lines = rl[Symbol.asyncIterator](); // يحتفظ بالأسطر حتى لو انكتبت قبل السؤال (مدخل piped)

  // Ctrl+C أو إغلاق المدخل أثناء الانتظار: نخرج بدون لمس السجل،
  // فيبقى آخر سجل محفوظ بحالة waiting_approval
  const cancel = () => {
    console.log('\nتم إيقاف الانتظار. سجل التنفيذ بقي بحالة waiting_approval.');
    process.exit(130);
  };
  rl.on('SIGINT', cancel);
  process.once('SIGINT', cancel);

  const ask = async (question) => {
    process.stdout.write(question);
    const { value, done } = await lines.next();
    if (done) cancel();
    return value.trim();
  };

  try {
    let answer;
    do {
      answer = (await ask('هل توافق على الرد؟ (y/n): ')).toLowerCase();
    } while (!['y', 'yes', 'n', 'no'].includes(answer));

    const decidedBy = currentUser();
    if (answer.startsWith('y')) return { decision: 'approved', comment: '', decidedBy };

    const comment = await ask('ملاحظة الرفض (اختياري): ');
    return { decision: 'rejected', comment, decidedBy };
  } finally {
    process.removeListener('SIGINT', cancel);
    rl.close();
  }
}

module.exports = { requestApproval };
