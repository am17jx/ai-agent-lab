// اختبارات lib/askClaude.js بـ claude وهمي: سكربت Node باسم "claude" بمجلد مؤقت هو الوحيد بالـ PATH.
// ما في أي اتصال بـ Claude الحقيقي: الـ PATH ما بيه غير الوهمي (والسكربت يشتغل بمسار node المطلق).
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FAKE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-claude-'));
const EMPTY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'no-claude-'));
fs.writeFileSync(
  path.join(FAKE_DIR, 'claude'),
  `#!${process.execPath}
const fs = require('fs');
const stdin = fs.readFileSync(0, 'utf8');
const mode = process.env.FAKE_CLAUDE_MODE || 'echo';
if (mode === 'echo') {
  // يرجّع اللي استلمه حتى الاختبار يفحصه
  const report = { argv: process.argv.slice(2), stdin, cwd: process.cwd(), cwdFiles: fs.readdirSync(process.cwd()) };
  process.stdout.write(JSON.stringify({ is_error: false, result: JSON.stringify(report) }));
} else if (mode === 'is_error') {
  process.stdout.write(JSON.stringify({ is_error: true, subtype: 'error_max_turns' }));
} else if (mode === 'bad_json') {
  process.stdout.write('هذا مو JSON');
} else if (mode === 'exit_1') {
  process.stderr.write('خطأ من claude الوهمي');
  process.exit(1);
} else if (mode === 'hang') {
  setTimeout(() => {}, 60000);
}
`,
  { mode: 0o755 }
);

process.env.PATH = FAKE_DIR;
const { askClaude } = require('../lib/askClaude');

after(() => {
  fs.rmSync(FAKE_DIR, { recursive: true, force: true });
  fs.rmSync(EMPTY_DIR, { recursive: true, force: true });
});

const withMode = async (mode, fn) => {
  process.env.FAKE_CLAUDE_MODE = mode;
  try { return await fn(); } finally { delete process.env.FAKE_CLAUDE_MODE; }
};
const echo = async (prompt) => JSON.parse(await withMode('echo', () => askClaude(prompt)));

describe('askClaude: تمرير الـ prompt', () => {
  test('الـ prompt يمر عن طريق stdin، ومو موجود بالـ argv (ما يظهر بـ ps)', async () => {
    const prompt = 'الشكوى: رقم طلبي ١٠٢٣٤ — MARKER-7f3a';
    const report = await echo(prompt);
    assert.equal(report.stdin, prompt);
    assert.ok(!report.argv.join(' ').includes('MARKER-7f3a'), 'الـ prompt ظهر بالـ argv');
  });

  test('نص عربي كبير (~500 ألف حرف) يوصل كامل وبدون تشويه بالحروف', async () => {
    const prompt = 'شكوى طويلة ١٢٣ '.repeat(35000);
    const report = await echo(prompt);
    assert.equal(report.stdin.length, prompt.length);
    assert.equal(report.stdin, prompt);
  });
});

describe('askClaude: العزل', () => {
  test('خيارات العزل كلها موجودة بالـ argv', async () => {
    const { argv } = await echo('x');
    const valueAfter = (flag) => argv[argv.indexOf(flag) + 1];

    assert.equal(argv[0], '-p');
    assert.ok(argv.includes('--tools'));
    assert.equal(valueAfter('--tools'), ''); // "" = بدون أي أداة مدمجة
    assert.equal(valueAfter('--disallowedTools'), 'mcp__*');
    assert.equal(valueAfter('--max-turns'), '1');
    assert.equal(valueAfter('--output-format'), 'json');
    for (const flag of ['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) {
      assert.ok(argv.includes(flag), `ناقص: ${flag}`);
    }
  });

  test('يشتغل من مجلد مؤقت فاضي، مو من مجلد المشروع', async () => {
    const { cwd, cwdFiles } = await echo('x');
    assert.deepEqual(cwdFiles, []);
    assert.notEqual(fs.realpathSync(cwd), fs.realpathSync(path.join(__dirname, '..')));
    assert.ok(fs.realpathSync(cwd).startsWith(fs.realpathSync(os.tmpdir())));
  });
});

describe('askClaude: الأخطاء', () => {
  test('is_error من Claude يرمي خطأ', async () => {
    await assert.rejects(withMode('is_error', () => askClaude('x')), /Claude رجع خطأ: error_max_turns/);
  });

  test('رد مو JSON يرمي خطأ', async () => {
    await assert.rejects(withMode('bad_json', () => askClaude('x')), /مو JSON صالح/);
  });

  test('خروج برمز غير صفر: رسالة stderr توصل', async () => {
    await assert.rejects(withMode('exit_1', () => askClaude('x')), /خطأ من claude الوهمي/);
  });

  test('انتهاء المهلة: يرمي ويقتل العملية بدون ما ينتظر', async () => {
    const started = Date.now();
    await assert.rejects(withMode('hang', () => askClaude('x', { timeoutMs: 300 })), /انتهت المهلة/);
    assert.ok(Date.now() - started < 5000);
  });

  test('claude غير موجود بالـ PATH: رسالة واضحة', async () => {
    const saved = process.env.PATH;
    process.env.PATH = EMPTY_DIR;
    try {
      await assert.rejects(askClaude('x'), /أمر claude غير موجود بالـ PATH/);
    } finally {
      process.env.PATH = saved;
    }
  });
});
