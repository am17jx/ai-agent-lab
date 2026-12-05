// ملفات الفريق: ملفات يرفعها المستخدم، أو ملفات من رابط GitHub عام (ملف أو مجلد أو ريبو كامل).
// الـ Agents ما يقدرون يفتحون ملفات أو إنترنت (عزل claude -p)، فالسيرفر يقرا المحتوى هنا،
// والمحتوى يدخل بالـ prompt كنص داخل <file>. قراءة بس: ما في أي كتابة على GitHub، وما في توكن.

const MAX_FILES = 20;
const MAX_FILE_CHARS = 50_000;
const MAX_TOTAL_CHARS = 150_000;
const GITHUB_TIMEOUT_MS = 15_000;
// حد التحميل بالبايت: كل حرف (بحساب JS) أقصى شي 3 بايت بـ UTF-8، فالملف اللي يدخل بـ MAX_FILE_CHARS
// ما يوصل هذا الحد أبدًا (4 أضعاف للاحتياط)
const MAX_FILE_BYTES = MAX_FILE_CHARS * 4;

// ملفات الريبو اللي ناخذها: نص وكود بس، بدون مجلدات البناء والمكتبات وملفات القفل وملفات .env (أسرار)
const TEXT_EXTENSIONS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'json', 'md', 'txt', 'py', 'java', 'go', 'rb', 'php', 'c', 'h', 'cpp', 'hpp', 'cs',
  'rs', 'swift', 'kt', 'dart', 'sh', 'yml', 'yaml', 'toml', 'ini', 'sql', 'html', 'css', 'scss', 'vue', 'svelte', 'xml',
]);
const TEXT_NAMES = new Set(['Dockerfile', 'Makefile', 'README', 'LICENSE']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', '.git', '.next', '__pycache__', 'venv', '.venv']);
const LOCK_FILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'Cargo.lock', 'composer.lock']);

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const invalid = (message) => Object.assign(new Error(message), { code: 'INVALID_INPUT' });
// GitHub ما يرد أو رفض (مثل حد الطلبات): مو غلط من المستخدم
const githubFailed = (message) => Object.assign(new Error(message), { code: 'GITHUB_FAILED' });

// الاسم يدخل بـ <file name="...">: بدون علامات تكسر الوسم، وبدون أحرف تحكم
const cleanPath = (name) => String(name).replace(/[\u0000-\u001f"<>]/g, '').trim().slice(0, 200);
const isBinary = (content) => content.includes('\u0000');

// ملفات مرفوعة من الواجهة: [{ name, content }]
function checkUploads(files) {
  if (files === undefined || files === null) return [];
  if (!Array.isArray(files)) throw invalid('files لازم تكون قائمة ملفات');
  if (files.length > MAX_FILES) throw invalid(`أقصى شي ${MAX_FILES} ملف`);
  return files.map((file, i) => {
    if (!isPlainObject(file) || typeof file.name !== 'string' || typeof file.content !== 'string') {
      throw invalid(`الملف رقم ${i + 1}: لازم name و content نصوص`);
    }
    // الملف المرفوع: اسمه بس، بدون مسار
    const name = cleanPath(file.name.split(/[\\/]/).pop());
    if (!name) throw invalid(`الملف رقم ${i + 1} ما إله اسم`);
    if (isBinary(file.content)) throw invalid(`الملف ${name} مو نص (بيه بيانات ثنائية)`);
    if (file.content.length > MAX_FILE_CHARS) throw invalid(`الملف ${name} كبير: أكثر من ${MAX_FILE_CHARS} حرف`);
    return { name, content: file.content };
  });
}

// https://github.com/owner/repo، أو /tree/<ref>/<مجلد>، أو /blob/<ref>/<ملف>.
// الـ ref أول جزء بعد tree أو blob، فالفرع اللي باسمه / (مثل feature/x) ما ينفع
function parseGithubUrl(text) {
  const bad = () => invalid('رابط GitHub لازم يكون مثل https://github.com/owner/repo (أو رابط مجلد أو ملف بيه)');
  let url;
  try {
    url = new URL(String(text).trim());
  } catch {
    throw bad();
  }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname)) throw bad();
  // أجزاء المسار بالرابط مشفّرة (مثل %20): نفكها هنا، وننشفّرها مرة وحدة لما نبني رابط GitHub.
  // بعد الفك ما نقبل . أو .. أو / داخل جزء
  let parts;
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw bad();
  }
  if (parts.some((p) => p === '.' || p === '..' || /[\\/]/.test(p))) throw bad();
  const [owner, rawRepo, kind, ref, ...rest] = parts;
  const repo = rawRepo?.replace(/\.git$/, '');
  const safe = /^[A-Za-z0-9_.-]+$/;
  if (!safe.test(owner ?? '') || !safe.test(repo ?? '')) throw bad();
  if (kind === undefined) return { owner, repo, kind: 'repo', ref: null, path: '' };
  if (!['tree', 'blob'].includes(kind) || !ref) throw bad();
  const path = rest.join('/');
  if (kind === 'blob' && !path) throw bad();
  return { owner, repo, kind, ref, path };
}

function isWantedPath(path) {
  const parts = path.split('/');
  const base = parts.at(-1);
  if (parts.slice(0, -1).some((dir) => IGNORED_DIRS.has(dir))) return false;
  if (LOCK_FILES.has(base) || base.startsWith('.env')) return false;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? TEXT_EXTENSIONS.has(base.slice(dot + 1).toLowerCase()) : TEXT_NAMES.has(base);
}

// يقرا الرد لحد maxBytes بس، وإذا أكبر يوقف ويرجع null: رابط ملف ضخم ما ينقرا كله بالذاكرة.
// الأجزاء تنجمع بايتات وتتحول نص بالنهاية، حتى الحرف العربي المقسوم بين جزئين ما يتشوه
async function readCapped(res, maxBytes) {
  if (!res.body) return '';
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) return null; // الخروج من الحلقة يلغي باقي التحميل
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// يقرا من GitHub بحدود: maxFiles و maxChars (اللي باقي بعد الملفات المرفوعة).
// يرجع { files, skipped }: skipped = ملفات نص بالرابط ما انأخذت لأن الحد خلص
async function loadGithub(text, { maxFiles, maxChars, fetch: fetchFn = globalThis.fetch }) {
  const { owner, repo, kind, ref, path } = parseGithubUrl(text);
  const encode = (p) => p.split('/').map(encodeURIComponent).join('/');

  async function get(url, what) {
    let res;
    try {
      res = await fetchFn(url, {
        headers: { 'User-Agent': 'ai-agent-lab', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
    } catch {
      throw githubFailed(`ما قدرنا نوصل لـ GitHub (${what})`);
    }
    if (res.status === 404) throw invalid(`GitHub: ${what} مو موجود، أو الريبو مو عام`);
    if (res.status === 403 || res.status === 429) {
      throw githubFailed('GitHub رفض الطلب: ممكن خلص حد الطلبات بدون توكن (60 بالساعة). جرّب بعدين');
    }
    if (!res.ok) throw githubFailed(`GitHub رجّع ${res.status} (${what})`);
    return res;
  }
  const tooBig = (filePath) => invalid(`الملف ${filePath} من GitHub ما يدخل بالحد (${MAX_FILE_CHARS} حرف للملف، و ${MAX_TOTAL_CHARS} للكل)`);
  async function raw(branch, filePath) {
    const res = await get(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${encode(filePath)}`, filePath);
    const content = await readCapped(res, MAX_FILE_BYTES);
    if (content === null) throw tooBig(filePath);
    return content;
  }

  if (kind === 'blob') {
    const content = await raw(ref, path);
    if (isBinary(content)) throw invalid(`الملف ${path} من GitHub مو نص`);
    if (maxFiles < 1 || content.length > Math.min(MAX_FILE_CHARS, maxChars)) throw tooBig(path);
    return { files: [{ name: cleanPath(path), content }], skipped: 0 };
  }

  // ريبو أو مجلد: الفرع الافتراضي إذا ما انذكر، وبعدين شجرة الملفات كلها
  const branch = ref ?? (await (await get(`https://api.github.com/repos/${owner}/${repo}`, `الريبو ${owner}/${repo}`)).json()).default_branch;
  const tree = await (await get(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, `الفرع ${branch}`)).json();
  const prefix = path ? `${path}/` : '';
  const candidates = (tree.tree ?? [])
    .filter((e) => e.type === 'blob' && e.path.startsWith(prefix) && isWantedPath(e.path) && e.size <= MAX_FILE_CHARS)
    // الملفات اللي فوق أول (مثل README)، وبعدين بالترتيب
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));

  // الحجم من الشجرة بالبايت، والحد بالحروف: البايت أكبر أو يساوي، فالاختيار ما يعدّي الحد
  const chosen = [];
  let used = 0;
  for (const entry of candidates) {
    if (chosen.length < maxFiles && used + entry.size <= maxChars) {
      chosen.push(entry);
      used += entry.size;
    }
  }
  if (chosen.length === 0) throw invalid('ما لكينا ملفات نص بالرابط تدخل بالحد');
  const files = [];
  for (const entry of chosen) {
    const content = await raw(branch, entry.path);
    if (!isBinary(content)) files.push({ name: cleanPath(entry.path), content });
  }
  return { files, skipped: candidates.length - chosen.length };
}

// كل ملفات الفريق: المرفوعة أول، وبعدها GitHub باللي باقي من الحد
async function collectFiles({ files, github }, { fetch } = {}) {
  const uploads = checkUploads(files);
  const total = uploads.reduce((sum, f) => sum + f.content.length, 0);
  if (total > MAX_TOTAL_CHARS) throw invalid(`الملفات كبيرة: أكثر من ${MAX_TOTAL_CHARS} حرف بالمجموع`);
  if (github === undefined || github === null || String(github).trim() === '') return { files: uploads, skipped: 0 };
  if (typeof github !== 'string') throw invalid('github لازم يكون رابط نص');
  const fromGithub = await loadGithub(github, { maxFiles: MAX_FILES - uploads.length, maxChars: MAX_TOTAL_CHARS - total, fetch });
  return { files: [...uploads, ...fromGithub.files], skipped: fromGithub.skipped };
}

// للـ prompt: كل ملف بوسمه. فاضي إذا ما فيه ملفات
const formatFiles = (files) => files.map((f) => `<file name="${f.name}">\n${f.content}\n</file>`).join('\n\n');

// العكس: رد team_editor (نفس شكل formatFiles) ← الملفات اللي تغيّرت [{ name, content }].
// بس أسماء من الملفات اللي استلمها الفريق: ما يقدر يسوي ملف جديد أو يكتب على ملف ثاني.
// واللي محتواه نفس الأصل ما ينحسب، وإذا نفس الملف تكرر ناخذ آخر نسخة.
// السطر الفاضي بآخر الملف (إذا الأصل بيه) يبقى: النموذج غالبًا يشيله، وهذا تغيير ما طلبه أحد
const FILE_BLOCK = /<file name="([^"]*)">\n?([\s\S]*?)\n?<\/file>/g;
function parseEdits(text, files) {
  const edits = new Map();
  for (const [, name, written] of String(text ?? '').matchAll(FILE_BLOCK)) {
    const original = files.find((f) => f.name === name);
    const content = original?.content.endsWith('\n') && !written.endsWith('\n') ? `${written}\n` : written;
    if (original && content !== original.content) edits.set(name, content);
    else edits.delete(name);
  }
  return [...edits].map(([name, content]) => ({ name, content }));
}

module.exports = { collectFiles, parseGithubUrl, formatFiles, parseEdits, MAX_FILES, MAX_FILE_CHARS, MAX_TOTAL_CHARS };
