const readline = require('readline');

// دالة الموافقة البشرية عبر الترمينال. تُمرَّر للمحرك: runWorkflow(path, input, { approve: requestApproval })
// ترجع { decision: 'approved' | 'rejected', comment }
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

    if (answer.startsWith('y')) return { decision: 'approved', comment: '' };

    const comment = await ask('ملاحظة الرفض (اختياري): ');
    return { decision: 'rejected', comment };
  } finally {
    process.removeListener('SIGINT', cancel);
    rl.close();
  }
}

module.exports = { requestApproval };
