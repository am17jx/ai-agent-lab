// اختبار دالة الموافقة بالترمينال (lib/approval.js) بعملية منفصلة ومدخل piped، بدون إنسان ينتظر
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APPROVAL = path.join(__dirname, '..', 'lib', 'approval.js');

// يشغّل requestApproval بعملية ثانية ويرجّع النتيجة اللي طبعتها
function runApproval(stdinText) {
  const script = `
    const { requestApproval } = require(${JSON.stringify(APPROVAL)});
    requestApproval({ reply: 'رد تجريبي للموافقة' }).then((r) => console.log('RESULT:' + JSON.stringify(r)));
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script]);
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => {
      // السؤال ينكتب بدون سطر جديد، فـ RESULT ممكن يجي بنفس سطر السؤال
      const match = out.match(/RESULT:(\{.*\})/);
      resolve({ code, result: match ? JSON.parse(match[1]) : null, out });
    });
    child.stdin.end(stdinText);
  });
}

const expectedUser = (() => {
  try { return os.userInfo().username; } catch { return null; }
})();

describe('requestApproval (الترمينال)', () => {
  test('y: approved ومعه اسم مستخدم النظام', async () => {
    const { code, result } = await runApproval('y\n');
    assert.equal(code, 0);
    assert.deepEqual(result, { decision: 'approved', comment: '', decidedBy: expectedUser });
  });

  test('n + سبب: rejected والسبب واسم المستخدم محفوظين', async () => {
    const { result } = await runApproval('n\nالرد عام وما يذكر رقم الطلب\n');
    assert.deepEqual(result, { decision: 'rejected', comment: 'الرد عام وما يذكر رقم الطلب', decidedBy: expectedUser });
  });

  test('يعرض inputs بشكل مقروء (اسم الحقل والنص)، مو JSON خام', async () => {
    const { out } = await runApproval('y\n');
    assert.match(out, /reply:\nرد تجريبي للموافقة/);
    assert.ok(!out.includes('{"reply"'));
  });

  test('مدخل غلط يعيد السؤال', async () => {
    const { result } = await runApproval('maybe\nx\nyes\n');
    assert.equal(result.decision, 'approved');
  });

  test('المدخل انقطع قبل الجواب: يخرج بـ 130 بدون نتيجة', async () => {
    const { code, result } = await runApproval('');
    assert.equal(code, 130);
    assert.equal(result, null);
  });
});
