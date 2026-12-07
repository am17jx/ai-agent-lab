const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// claude -p هو Claude Code كامل (يقرأ ملفات ويشغّل أوامر). الـ Agents تحتاج فقط
// تقرأ نص وترجع JSON، فنعزلها حتى لو نجح حقن تعليمات (prompt injection).
// الخيارات موثقة بـ https://code.claude.com/docs/en/cli-reference

// مجلد فاضي يشتغل بيه Claude، بعيد عن ملفات المشروع (ينحذف عند الخروج)
const SANDBOX_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-sandbox-'));
process.on('exit', () => {
  try { fs.rmSync(SANDBOX_DIR, { recursive: true, force: true }); } catch {}
});

const CLAUDE_ARGS = [
  '-p',                           // وضع print: الـ prompt يجي من stdin (مو argument)
  '--tools', '',                  // بدون أي أداة مدمجة
  '--disallowedTools', 'mcp__*',  // --tools ما يشمل أدوات MCP، فنمنعها هنا
  '--strict-mcp-config',          // ما يحمّل MCP servers من الإعدادات
  '--max-turns', '1',             // جولة وحدة فقط (print mode only)
  '--disable-slash-commands',     // بدون skills/commands
  '--no-session-persistence',     // ما يحفظ الجلسة على القرص
  '--output-format', 'json',
];

const TIMEOUT_MS = 120_000;              // دقيقتين كحد أقصى لكل طلب
const MAX_OUTPUT_CHARS = 10 * 1024 * 1024;

// الـ prompt (وبيه نص الشكوى) يمر عن طريق stdin، مو كـ argument،
// حتى ما يظهر بقائمة العمليات (ps) لأي مستخدم على نفس الجهاز. وما يمر على shell.
//
// systemPrompt (اختياري): يروح كـ --system-prompt ويبدّل system prompt مال Claude Code كله.
//   هذا argument فيظهر بـ ps: للتعليمات الثابتة من ملف الإعدادات فقط، وبيانات الزبون ما تروح بيه أبدًا.
//   القيمة اللي تبدأ بـ "-" تنقرأ كقيمة للخيار مو كخيار ثاني (جربناها مع claude 2.1.332).
//
// model (اختياري): يروح كـ --model، مثل opus أو sonnet أو اسم مودل كامل. بدونه: المودل الافتراضي بإعدادات Claude Code
//
// effort (اختياري): يروح كـ --effort، low أو medium أو high. بدونه: الجهد الافتراضي بإعدادات Claude Code
//   (جرّبناه مع claude 2.1.332 على sonnet و haiku)
function askClaude(prompt, { timeoutMs = TIMEOUT_MS, systemPrompt, model, effort } = {}) {
  const args = [...CLAUDE_ARGS];
  if (systemPrompt !== undefined) args.push('--system-prompt', systemPrompt);
  if (model !== undefined) args.push('--model', model);
  if (effort !== undefined) args.push('--effort', effort);

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: SANDBOX_DIR, stdio: ['pipe', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish(reject, new Error(`انتهت المهلة (${timeoutMs / 1000} ثانية)`));
    }, timeoutMs);

    // setEncoding يمنع تشويه الحروف العربية لو انقسم حرف بين دفعتين
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT_CHARS) {
        child.kill('SIGTERM');
        finish(reject, new Error('رد Claude Code أكبر من الحد المسموح'));
      }
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 64 * 1024) stderr += chunk;
    });

    child.on('error', (err) => {
      finish(reject, err.code === 'ENOENT' ? new Error('أمر claude غير موجود بالـ PATH') : err);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      if (code !== 0) {
        return finish(reject, new Error(stderr.trim() || `claude انتهى بالرمز ${code ?? signal}`));
      }

      let data;
      try {
        data = JSON.parse(stdout);
      } catch {
        return finish(reject, new Error('رد Claude Code مو JSON صالح'));
      }

      if (data.is_error) {
        return finish(reject, new Error(`Claude رجع خطأ: ${data.subtype || data.result || 'غير معروف'}`));
      }

      finish(resolve, data.result);
    });

    // EPIPE إذا claude سكّر قبل ما نخلص الكتابة: نتجاهله هنا، والنتيجة تنحسم من close
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
}

module.exports = { askClaude };
