// اختبارات ملفات الفريق (lib/teamFiles.js): الملفات المرفوعة، ورابط GitHub بـ fetch وهمي (ما في اتصال حقيقي)
// حماية: لو تسرّب وكيل حقيقي للاختبار، يفشل لأن أمر claude غير موجود بالـ PATH
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { collectFiles, parseGithubUrl, formatFiles, parseEdits, MAX_FILES, MAX_FILE_CHARS } = require('../lib/teamFiles');
const { runTeam } = require('../lib/team');

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function tmpRunsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-files-test-'));
  tmpDirs.push(dir);
  return dir;
}

// fetch وهمي: كل رابط ← { status, body }، والرد Response حقيقي (الكود يقرا body كـ stream).
// body نص، أو كائن (JSON)، أو ReadableStream. الرابط اللي مو موجود يرجع 404، و Error يرمي (مثل انقطاع الشبكة)
function fakeFetch(routes) {
  const fn = async (url, init) => {
    fn.calls.push({ url, headers: init.headers });
    const route = Object.hasOwn(routes, url) ? routes[url] : { status: 404, body: '' };
    if (route instanceof Error) throw route;
    const { status = 200, body } = route;
    return new Response(typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body), { status });
  };
  fn.calls = [];
  return fn;
}

const API = 'https://api.github.com/repos/acme/app';
const RAW = 'https://raw.githubusercontent.com/acme/app';
const blob = (p, size = 10) => ({ path: p, type: 'blob', size });
const TREE = {
  tree: [
    { path: 'src', type: 'tree' },
    blob('src/b.js'), blob('src/a.ts'), blob('README.md'), blob('Dockerfile'),
    blob('node_modules/x/index.js'), blob('package-lock.json'), blob('.env'), blob('.env.local'),
    blob('logo.png'), blob('src/huge.js', MAX_FILE_CHARS + 1), blob('docs/guide.md'),
  ],
};
const repoRoutes = (extra = {}) => ({
  [API]: { body: { default_branch: 'main' } },
  [`${API}/git/trees/main?recursive=1`]: { body: TREE },
  [`${RAW}/main/README.md`]: { body: '# app' },
  [`${RAW}/main/Dockerfile`]: { body: 'FROM node' },
  [`${RAW}/main/src/a.ts`]: { body: 'export const a = 1;' },
  [`${RAW}/main/src/b.js`]: { body: 'const b = 2;' },
  [`${RAW}/main/docs/guide.md`]: { body: 'دليل' },
  ...extra,
});
const codeOf = async (promise) => {
  try {
    await promise;
  } catch (err) {
    return err.code;
  }
  return 'ما رمى';
};

describe('parseGithubUrl', () => {
  test('ريبو، و .git، ومجلد، وملف', () => {
    assert.deepEqual(parseGithubUrl('https://github.com/acme/app'), { owner: 'acme', repo: 'app', kind: 'repo', ref: null, path: '' });
    assert.deepEqual(parseGithubUrl(' https://github.com/acme/app.git/ '), { owner: 'acme', repo: 'app', kind: 'repo', ref: null, path: '' });
    assert.deepEqual(parseGithubUrl('https://github.com/acme/app/tree/dev/src/lib'), { owner: 'acme', repo: 'app', kind: 'tree', ref: 'dev', path: 'src/lib' });
    assert.deepEqual(parseGithubUrl('https://github.com/acme/app/blob/main/src/a.js?plain=1#L3'), { owner: 'acme', repo: 'app', kind: 'blob', ref: 'main', path: 'src/a.js' });
  });

  test('غير github.com أو http أو شكل غلط: INVALID_INPUT', () => {
    for (const url of [
      'http://github.com/acme/app', 'https://github.com.evil.com/acme/app', 'https://evil.com/acme/app', 'https://raw.githubusercontent.com/acme/app/main/a.js',
      'https://github.com/acme', 'https://github.com/acme/app/issues/1', 'https://github.com/acme/app/blob/main/%2E%2E/x', 'https://github.com/acme/app/blob/main/a%2Fb', 'https://github.com/acme/app/blob/main', 'مو رابط', 'file:///etc/passwd',
    ]) {
      assert.throws(() => parseGithubUrl(url), (err) => err.code === 'INVALID_INPUT', url);
    }
  });
});

describe('رابط GitHub', () => {
  test('ريبو كامل: الفرع الافتراضي، وملفات النص بس (بدون node_modules والقفل و .env والصور والكبيرة)، واللي فوق أول', async () => {
    const fetch = fakeFetch(repoRoutes());
    const { files, skipped } = await collectFiles({ github: 'https://github.com/acme/app' }, { fetch });
    assert.deepEqual(files.map((f) => f.name), ['Dockerfile', 'README.md', 'docs/guide.md', 'src/a.ts', 'src/b.js']);
    assert.equal(files[3].content, 'export const a = 1;');
    assert.equal(skipped, 0);
    assert.ok(fetch.calls.every((c) => c.headers['User-Agent'] === 'ai-agent-lab'), 'بدون أي معلومات شخصية بالطلب');
    assert.ok(!fetch.calls.some((c) => /\.env|node_modules|lock|png|huge/.test(c.url)), 'الملفات المستبعدة ما انطلبت أصلًا');
  });

  test('مجلد: ملفاته بس، والحد يحسب الملفات المرفوعة، واللي ما دخل ينعد', async () => {
    const fetch = fakeFetch(repoRoutes());
    const sub = await collectFiles({ github: 'https://github.com/acme/app/tree/main/src' }, { fetch });
    assert.deepEqual(sub.files.map((f) => f.name), ['src/a.ts', 'src/b.js']);
    assert.ok(!fetch.calls.some((c) => c.url === API), 'الفرع مذكور بالرابط، فما نسأل عن الافتراضي');

    const uploads = Array.from({ length: MAX_FILES - 1 }, (_, i) => ({ name: `f${i}.txt`, content: 'x' }));
    const limited = await collectFiles({ files: uploads, github: 'https://github.com/acme/app' }, { fetch: fakeFetch(repoRoutes()) });
    assert.equal(limited.files.length, MAX_FILES);
    assert.equal(limited.files.at(-1).name, 'Dockerfile');
    assert.equal(limited.skipped, 4);
  });

  test('ملف واحد: من raw، والملف الثنائي مرفوض', async () => {
    const fetch = fakeFetch({ [`${RAW}/dev/src/a%20b.js`]: { body: 'let x;' }, [`${RAW}/dev/bin.dat`]: { body: 'a\u0000b' } });
    const { files } = await collectFiles({ github: 'https://github.com/acme/app/blob/dev/src/a%20b.js' }, { fetch });
    assert.deepEqual(files, [{ name: 'src/a b.js', content: 'let x;' }], 'الاسم بعد فك التشفير، والرابط مشفّر مرة وحدة');
    assert.equal(await codeOf(collectFiles({ github: 'https://github.com/acme/app/blob/dev/bin.dat' }, { fetch })), 'INVALID_INPUT');
  });

  test('رابط ملف ضخم: يوقف التحميل أول ما يعدّي الحد، وما يقرا الملف كله', async () => {
    // 100 جزء × 10 آلاف بايت = مليون بايت. بدون الحد ينقرا كله (pulls = 100)
    let pulls = 0;
    const huge = new ReadableStream({
      pull(controller) {
        if (++pulls > 100) return controller.close();
        controller.enqueue(new TextEncoder().encode('x'.repeat(10_000)));
      },
    });
    const fetch = fakeFetch({ [`${RAW}/main/huge.log.txt`]: { body: huge } });
    const err = await collectFiles({ github: 'https://github.com/acme/app/blob/main/huge.log.txt' }, { fetch }).catch((e) => e);
    assert.equal(err.code, 'INVALID_INPUT');
    assert.match(err.message, /ما يدخل بالحد/);
    assert.ok(pulls <= 25, `قرا ${pulls} جزء (كل جزء 10 آلاف بايت، والحد ${MAX_FILE_CHARS * 4} بايت)`);
  });

  test('حرف عربي مقسوم بين جزئين من الرد يوصل سليم', async () => {
    const bytes = new TextEncoder().encode('مرحبا');
    const split = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 3)); c.enqueue(bytes.slice(3)); c.close(); } });
    const fetch = fakeFetch({ [`${RAW}/main/hi.txt`]: { body: split } });
    const { files } = await collectFiles({ github: 'https://github.com/acme/app/blob/main/hi.txt' }, { fetch });
    assert.equal(files[0].content, 'مرحبا');
  });

  test('404 = رابط غلط (INVALID_INPUT)، و 403 أو انقطاع = GITHUB_FAILED، ورسالة واضحة', async () => {
    const github = 'https://github.com/acme/app';
    await assert.rejects(collectFiles({ github }, { fetch: fakeFetch({}) }), (err) => err.code === 'INVALID_INPUT' && /مو موجود، أو الريبو مو عام/.test(err.message));
    await assert.rejects(collectFiles({ github }, { fetch: fakeFetch({ [API]: { status: 403, body: {} } }) }), (err) => err.code === 'GITHUB_FAILED' && /حد الطلبات/.test(err.message));
    assert.equal(await codeOf(collectFiles({ github }, { fetch: fakeFetch({ [API]: new Error('ECONNRESET') }) })), 'GITHUB_FAILED');
    // ريبو ما بيه ملفات نص
    const empty = { [API]: { body: { default_branch: 'main' } }, [`${API}/git/trees/main?recursive=1`]: { body: { tree: [blob('logo.png')] } } };
    await assert.rejects(collectFiles({ github }, { fetch: fakeFetch(empty) }), /ما لكينا ملفات نص/);
  });
});

describe('الملفات المرفوعة', () => {
  test('الاسم بدون مسار ولا علامات تكسر الوسم، وبدون رابط ما يصير أي طلب', async () => {
    const fetch = fakeFetch({});
    const { files } = await collectFiles({ files: [{ name: '../../etc/"pass<wd>', content: 'x' }], github: '  ' }, { fetch });
    assert.deepEqual(files, [{ name: 'passwd', content: 'x' }]);
    assert.equal(fetch.calls.length, 0);
  });

  test('أكثر من 20، أو ملف كبير أو ثنائي، أو المجموع أكثر من الحد، أو شكل غلط: INVALID_INPUT', async () => {
    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ name: `f${i}`, content: 'x' }));
    const big = 'x'.repeat(MAX_FILE_CHARS);
    for (const files of [
      many, [{ name: 'a', content: big + 'x' }], [{ name: 'a', content: 'a\u0000' }], [1, 2, 3, 4].map((i) => ({ name: `f${i}`, content: big })),
      'a.js', [{ name: 'a' }], [{ name: '', content: 'x' }],
    ]) {
      assert.equal(await codeOf(collectFiles({ files })), 'INVALID_INPUT', JSON.stringify(files).slice(0, 60));
    }
  });

  test('parseEdits: بس الملفات اللي تغيّرت ومن نفس الأسماء، والمحتوى يرجع حرف بحرف (حتى السطر الفاضي بالنهاية)', () => {
    const files = [{ name: 'a.js', content: 'let a = 1;\n' }, { name: 'src/b.md', content: '# b' }, { name: 'c.txt', content: 'c' }];
    // نفس شكل formatFiles يرجع نفس المحتوى
    assert.deepEqual(parseEdits(formatFiles(files), files), [], 'ما تغيّر شي');
    const edited = [{ name: 'a.js', content: 'let a = 2;\n' }, { name: 'src/b.md', content: '# b\n```js\nx\n```' }];
    assert.deepEqual(parseEdits(formatFiles(edited), files), edited);
    // ملف جديد، أو اسم ثاني، أو مسار يطلع برا: يتجاهل
    const sneaky = formatFiles([{ name: 'new.js', content: 'x' }, { name: '../a.js', content: 'x' }, { name: '/etc/passwd', content: 'x' }]);
    assert.deepEqual(parseEdits(sneaky, files), []);
    // نفس الملف مرتين: آخر نسخة، وإذا آخر نسخة نفس الأصل ما ينحسب
    assert.deepEqual(parseEdits('<file name="c.txt">\nc1\n</file>\n\n<file name="c.txt">\nc2\n</file>', files), [{ name: 'c.txt', content: 'c2' }]);
    assert.deepEqual(parseEdits('<file name="c.txt">\nc1\n</file>\n<file name="c.txt">\nc\n</file>', files), []);
    assert.deepEqual(parseEdits(null, files), [], 'null = ما تغيّر شي');
    // الأصل ينتهي بسطر فاضي والنموذج شاله: يرجع، فما يطلع تعديل على الفراغ بس
    assert.deepEqual(parseEdits('<file name="a.js">\nlet a = 1;\n</file>', files), []);
    assert.deepEqual(parseEdits('<file name="a.js">\nlet a = 3;\n</file>', files), [{ name: 'a.js', content: 'let a = 3;\n' }]);
  });

  test('parseEdits: ملف بيه </file> يرجع كامل، وسطر يبدي بوسم يخلي الرد كله مرفوض بدل ملف مقصوص', () => {
    const files = [{ name: 'fmt.js', content: 'const a = `\n</file>\n`;\nconst b = 1;\n' }, { name: 'b.txt', content: 'b' }];
    const edited = [{ name: 'fmt.js', content: 'const a = `\n</file>\n`;\nconst b = 2;\n' }, { name: 'b.txt', content: 'B' }];
    assert.deepEqual(parseEdits(formatFiles(files), files), [], 'نفس الملفات: ولا تعديل، مو ملف مقصوص');
    assert.deepEqual(parseEdits(formatFiles(edited), files), edited);
    assert.throws(() => parseEdits('<file name="b.txt">\nB\n<file name="x">\n</file>', files), /ما ينتهي بـ <\/file>/);
  });

  test('parseEdits: نهايات سطور Windows وعلامة BOM ترجع مثل الأصل', () => {
    const BOM = String.fromCharCode(0xfeff);
    const files = [{ name: 'w.txt', content: 'a\r\nb\r\nc\r\n' }, { name: 'bom.md', content: `${BOM}# a\n` }];
    assert.deepEqual(parseEdits('<file name="w.txt">\na\nb\nc\n</file>', files), [], 'نفس النص بـ \\n بس: ما تغيّر شي');
    assert.deepEqual(parseEdits('<file name="w.txt">\na\nB\nc\n</file>', files), [{ name: 'w.txt', content: 'a\r\nB\r\nc\r\n' }]);
    assert.deepEqual(parseEdits('<file name="bom.md">\n# b\n</file>', files), [{ name: 'bom.md', content: `${BOM}# b\n` }]);
  });

  test('اسمين نفس الشي بالمرفوعة: INVALID_INPUT. وملف GitHub بنفس اسم ملف مرفوع ما ينأخذ (المرفوع ينكتب عليه)', async () => {
    const twice = await collectFiles({ files: [{ name: 'a.js', content: '1' }, { name: 'dir/a.js', content: '2' }] }).catch((e) => e);
    assert.equal(twice.code, 'INVALID_INPUT');
    assert.match(twice.message, /بنفس الاسم: a\.js/);

    const repo = await collectFiles({ files: [{ name: 'README.md', content: 'محلي' }], github: 'https://github.com/acme/app' }, { fetch: fakeFetch(repoRoutes()) });
    assert.deepEqual(repo.files.map((f) => f.name), ['README.md', 'Dockerfile', 'docs/guide.md', 'src/a.ts', 'src/b.js']);
    assert.equal(repo.files[0].content, 'محلي');
    assert.equal(repo.skipped, 1);

    const fetch = fakeFetch({});
    const one = await collectFiles({ files: [{ name: 'README.md', content: 'محلي' }], github: 'https://github.com/acme/app/blob/main/README.md' }, { fetch });
    assert.deepEqual(one, { files: [{ name: 'README.md', content: 'محلي' }], skipped: 1 });
    assert.equal(fetch.calls.length, 0, 'ما انطلب أصلًا');
  });

  test('ملف GitHub مو UTF-8 (مثل Windows-1256): الملف الواحد مرفوض، وبالمجلد ينشال', async () => {
    const cp1256 = () => new ReadableStream({ start(c) { c.enqueue(new Uint8Array([0xc7, 0xe1, 0xcf, 0xe1, 0xc9])); c.close(); } });
    const single = await collectFiles({ github: 'https://github.com/acme/app/blob/main/old.txt' }, { fetch: fakeFetch({ [`${RAW}/main/old.txt`]: { body: cp1256() } }) }).catch((e) => e);
    assert.equal(single.code, 'INVALID_INPUT');
    assert.match(single.message, /مو نص UTF-8/);
    const { files } = await collectFiles({ github: 'https://github.com/acme/app' }, { fetch: fakeFetch(repoRoutes({ [`${RAW}/main/README.md`]: { body: cp1256() } })) });
    assert.ok(!files.some((f) => f.name === 'README.md'));
    assert.equal(files.length, 4);
  });

  test('formatFiles: كل ملف بوسمه، وفاضي إذا ما فيه ملفات', () => {
    assert.equal(formatFiles([{ name: 'a.js', content: 'x' }, { name: 'b.md', content: 'y' }]), '<file name="a.js">\nx\n</file>\n\n<file name="b.md">\ny\n</file>');
    assert.equal(formatFiles([]), '');
  });
});

describe('الفريق مع ملفات', () => {
  test('القائد بالبداية والأعضاء يستلمون المحتوى، والقائد بالجولات الأسماء بس، والسجل بيه الرابط والملفات', async () => {
    const calls = [];
    const record = (id, fn) => async (inputs) => { calls.push({ id, inputs }); return fn(inputs); };
    const agents = {
      team_planner: record('team_planner', () => ({ roles: 'dev: يكتب' })),
      team_lead: record('team_lead', ({ history }) => (history.length ? { next: 'done', result: 'تم' } : { next: 'dev', task: 'صلّح' })),
      team_member: record('team_member', () => ({ result: 'صلّحت' })),
      team_editor: record('team_editor', () => ({ files: '<file name="a.js">\nconst a = 10;\n</file>' })),
    };
    const runsDir = tmpRunsDir();
    const fetch = fakeFetch({ [`${RAW}/main/src/b.js`]: { body: 'const b = 2;' } });
    await runTeam(
      { goal: 'صلّح', size: 1, files: [{ name: 'a.js', content: 'const a = 1;' }], github: 'https://github.com/acme/app/blob/main/src/b.js' },
      { agents, runsDir, fetch, log() {} }
    );

    const text = '<file name="a.js">\nconst a = 1;\n</file>\n\n<file name="src/b.js">\nconst b = 2;\n</file>';
    assert.equal(calls.find((c) => c.id === 'team_planner').inputs.files, text);
    assert.deepEqual(calls.find((c) => c.id === 'team_lead').inputs.files, ['a.js', 'src/b.js']);
    assert.equal(calls.find((c) => c.id === 'team_member').inputs.files, text);

    const [log] = fs.readdirSync(runsDir).map((f) => JSON.parse(fs.readFileSync(path.join(runsDir, f), 'utf8')));
    assert.equal(log.status, 'completed');
    assert.equal(log.input.github, 'https://github.com/acme/app/blob/main/src/b.js');
    assert.deepEqual(log.steps[0].files, [{ name: 'a.js', chars: 12 }, { name: 'src/b.js', chars: 12 }]);
    assert.equal(log.steps[0].skippedFiles, 0);
    assert.equal(log.steps[0].input.files[1].content, 'const b = 2;', 'المحتوى بمدخل الخطوة');
    assert.equal(calls.find((c) => c.id === 'team_editor').inputs.files, text, 'المحرر يستلم المحتوى الأصلي كامل');
    assert.deepEqual(log.output.edits, [{ name: 'a.js', content: 'const a = 10;' }]);
  });

  test('رابط غلط: يرجع خطأ قبل أي Agent وقبل ما ينحفظ سجل', async () => {
    let called = false;
    const agent = async () => { called = true; return {}; };
    const runsDir = tmpRunsDir();
    await assert.rejects(
      runTeam({ goal: 'x', size: 1, github: 'https://gitlab.com/a/b' }, { agents: { team_planner: agent, team_lead: agent, team_member: agent, team_editor: agent }, runsDir, fetch: fakeFetch({}), log() {} }),
      (err) => err.code === 'INVALID_INPUT'
    );
    assert.equal(called, false);
    assert.deepEqual(fs.readdirSync(runsDir), []);
  });
});
