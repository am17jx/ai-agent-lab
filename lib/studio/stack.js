// نعرف نوع المشروع من الملفات الموجودة بجذره، بدون ما نشغّل أي شي
const fs = require('fs');
const path = require('path');

const MARKERS = [
  ['package.json', 'Node.js'],
  ['deno.json', 'Deno'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['setup.py', 'Python'],
  ['manage.py', 'Django'],
  ['Cargo.toml', 'Rust'],
  ['go.mod', 'Go'],
  ['pom.xml', 'Java'],
  ['build.gradle', 'Java'],
  ['build.gradle.kts', 'Kotlin'],
  ['composer.json', 'PHP'],
  ['artisan', 'Laravel'],
  ['Gemfile', 'Ruby'],
  ['pubspec.yaml', 'Flutter'],
  ['Package.swift', 'Swift'],
  ['CMakeLists.txt', 'C++'],
  ['Dockerfile', 'Docker'],
  ['docker-compose.yml', 'Docker'],
  ['compose.yaml', 'Docker'],
];
const EXTENSION_MARKERS = [[/\.(sln|slnx|csproj)$/i, '.NET'], [/\.uproject$/i, 'Unreal'], [/\.ipynb$/i, 'Jupyter']];

// أشهر المكتبات بملف package.json: الاسم بالـ dependencies ← الاسم للعرض
const NODE_LIBRARIES = [
  ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@angular/core', 'Angular'], ['svelte', 'Svelte'], ['astro', 'Astro'],
  ['react-native', 'React Native'], ['expo', 'Expo'], ['react', 'React'], ['vue', 'Vue'], ['electron', 'Electron'],
  ['@nestjs/core', 'NestJS'], ['express', 'Express'], ['fastify', 'Fastify'], ['vite', 'Vite'],
  ['tailwindcss', 'Tailwind'], ['prisma', 'Prisma'], ['typescript', 'TypeScript'],
];

// ملفات تدل إن المجلد مشروع (لشاشة اختيار المجلد)
const PROJECT_FILES = new Set(['.git', 'CLAUDE.md', 'AGENTS.md', ...MARKERS.map(([name]) => name)]);
const looksLikeProject = (names) => names.some((n) => PROJECT_FILES.has(n) || EXTENSION_MARKERS.some(([re]) => re.test(n)));

const MAX_MANIFEST = 512 * 1024;

function nodeLibraries(root) {
  try {
    const file = path.join(root, 'package.json');
    if (fs.statSync(file).size > MAX_MANIFEST) return [];
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return NODE_LIBRARIES.filter(([name]) => Object.hasOwn(deps, name)).map(([, label]) => label);
  } catch {
    return []; // ملف مكسور أو مو موجود: نكتفي بالباقي
  }
}

// مجلد بعده ما بيه شغل: فاضي، أو بس ملفات مخفية و README. نوع مو معروف ما يعني إنه فاضي
function isBlank(root) {
  try {
    return fs.readdirSync(root).every((n) => n.startsWith('.') || /^(readme|license)(\.\w+)?$/i.test(n));
  } catch {
    return false;
  }
}

// مثل ['React', 'Vite', 'TypeScript']. limit: أقصى عدد للعرض
function detectStack(root, limit = 4) {
  let names;
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  const found = new Set();
  if (names.includes('package.json')) for (const label of nodeLibraries(root)) found.add(label);
  for (const [name, label] of MARKERS) if (names.includes(name)) found.add(label);
  for (const [re, label] of EXTENSION_MARKERS) if (names.some((n) => re.test(n))) found.add(label);
  // إذا عرفنا مكتبة محددة ما نحتاج كلمة Node.js العامة
  if (found.size > 1) found.delete('Node.js');
  return [...found].slice(0, limit);
}

// الفرع الحالي من .git/HEAD مباشرة: ما نشغّل git لكل بطاقة. بالـ worktree يكون .git ملف يأشر للمجلد الحقيقي
function readBranch(root) {
  try {
    let gitDir = path.join(root, '.git');
    if (fs.statSync(gitDir).isFile()) {
      const target = fs.readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
      if (!target || /^[\\/]{2}/.test(target)) return null;
      gitDir = path.resolve(root, target);
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    return head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : head.slice(0, 7);
  } catch {
    return null;
  }
}

module.exports = { isBlank, detectStack, looksLikeProject, readBranch };
