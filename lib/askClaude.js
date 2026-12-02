const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// claude -p هو Claude Code كامل (يقرأ ملفات ويشغّل أوامر). الـ Agents تحتاج فقط
// تقرأ نص وترجع JSON، فنعزلها حتى لو نجح حقن تعليمات (prompt injection).

// مجلد فاضي يشتغل بيه Claude، بعيد عن ملفات المشروع و.env (ينحذف عند الخروج)
const SANDBOX_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-sandbox-'));
process.on('exit', () => {
  try { fs.rmSync(SANDBOX_DIR, { recursive: true, force: true }); } catch {}
});

const CLAUDE_ARGS = [
  '--tools', '',                  // بدون أي أداة مدمجة
  '--disallowedTools', 'mcp__*',  // بدون أدوات MCP
  '--strict-mcp-config',          // ما يحمّل MCP servers من الإعدادات
  '--max-turns', '1',             // جولة وحدة فقط
  '--disable-slash-commands',     // بدون skills/commands
  '--no-session-persistence',     // ما يحفظ الجلسة على القرص
  '--output-format', 'json',
];

const TIMEOUT_MS = 120_000; // دقيقتين كحد أقصى لكل طلب

function askClaude(prompt) {
  return new Promise((resolve, reject) => {
    execFile(
      'claude',
      ['-p', prompt, ...CLAUDE_ARGS],
      { cwd: SANDBOX_DIR, maxBuffer: 10 * 1024 * 1024, timeout: TIMEOUT_MS },
      (err, stdout, stderr) => {
        if (err) {
          if (err.killed) return reject(new Error(`انتهت المهلة (${TIMEOUT_MS / 1000} ثانية)`));
          return reject(new Error(stderr || err.message));
        }

        let data;
        try {
          data = JSON.parse(stdout);
        } catch {
          return reject(new Error('رد Claude Code مو JSON صالح'));
        }

        if (data.is_error) {
          return reject(new Error(`Claude رجع خطأ: ${data.subtype || data.result || 'غير معروف'}`));
        }

        resolve(data.result);
      }
    );
  });
}

module.exports = { askClaude };
