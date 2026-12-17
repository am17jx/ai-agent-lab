// لغة الملف من اسمه، بأسماء highlight.js.
// Map مو كائن عادي: الكائن بيه خانات جاهزة مثل constructor، وهاي كلمة تجي بكلام الـ Agent
const BY_EXTENSION = new Map(Object.entries({
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', jsonc: 'json', json5: 'json', webmanifest: 'json', ipynb: 'json',
  html: 'xml', htm: 'xml', xml: 'xml', vue: 'xml', svelte: 'xml', astro: 'xml', xaml: 'xml', csproj: 'xml', plist: 'xml', svg: 'xml',
  css: 'css', scss: 'scss', less: 'less',
  md: 'markdown', mdx: 'markdown', markdown: 'markdown',
  py: 'python', pyi: 'python', rb: 'ruby', php: 'php', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift',
  go: 'go', rs: 'rust', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', m: 'objectivec', dart: 'dart',
  lua: 'lua', r: 'r', pl: 'perl', sql: 'sql', graphql: 'graphql', gql: 'graphql', prisma: 'graphql',
  sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell', psm1: 'powershell', bat: 'dos', cmd: 'dos',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'properties',
  diff: 'diff', patch: 'diff', gradle: 'java', vb: 'vbnet',
}));

const BY_NAME = new Map(Object.entries({
  dockerfile: 'dockerfile', containerfile: 'dockerfile', makefile: 'makefile', gemfile: 'ruby', rakefile: 'ruby',
  '.gitignore': 'ini', '.dockerignore': 'ini', '.npmrc': 'ini', '.editorconfig': 'ini', '.env': 'ini', '.prettierrc': 'json', '.babelrc': 'json',
}));

export function languageOf(name: string): string | undefined {
  const lower = name.slice(name.lastIndexOf('/') + 1).toLowerCase();
  const named = BY_NAME.get(lower);
  if (named) return named;
  if (lower.startsWith('.env.')) return 'ini';
  if (lower.startsWith('dockerfile.')) return 'dockerfile';
  const dot = lower.lastIndexOf('.');
  return dot === -1 ? undefined : BY_EXTENSION.get(lower.slice(dot + 1));
}

// اسم اللغة بكتلة كود بالجواب (```ts) ← لغة highlight.js
export function languageOfFence(tag: string): string | undefined {
  const name = tag.toLowerCase();
  return BY_EXTENSION.get(name) ?? BY_NAME.get(name) ?? (name || undefined);
}
