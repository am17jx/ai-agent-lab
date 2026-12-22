// صرف المشروع: نقرا أرقام التوكن من ملفات جلسات Claude نفسها، فيبين كل شي انصرف بهذا المجلد، حتى من الترمينال.
// الملفات تزيد من آخرها بس، فكل مرة نقرا الجديد. ونقرا الأرقام والوقت والموديل بس، مو الكلام
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isInside } = require('./paths');
const { folderKey } = require('./projects');

const MAX_DAYS = 90;
const CHUNK = 4 * 1024 * 1024;
const FIELDS = ['input', 'output', 'cacheWrite', 'cacheRead'];
const NEWLINE = 10;

const zero = () => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
const addTo = (sum, u) => {
  for (const f of FIELDS) sum[f] += u[f];
  return sum;
};
const spent = (u) => u.input + u.output + u.cacheWrite;

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// نفس تسمية Claude Code لمجلد الجلسات: كل حرف مو إنكليزي ولا رقم يصير -، والطويل ينقص وينضاف إله رمز
const folderName = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');

function sessionFolders(base, root) {
  const want = folderName(root).toLowerCase();
  let names = [];
  try {
    names = fs.readdirSync(base);
  } catch {
    return [];
  }
  return names.filter((n) => (want.length <= 200 ? n.toLowerCase() === want : n.toLowerCase().startsWith(`${want.slice(0, 200)}-`))).map((n) => path.join(base, n));
}

// كل ملفات المجلد: جلسة لكل ملف، وملفات الـ agents الفرعية تنحسب على جلستها
function filesIn(folder) {
  const out = [];
  const add = (file, session) => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat) out.push({ file, session, size: stat.size, at: stat.mtimeMs, born: stat.birthtimeMs });
  };
  for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.jsonl')) add(path.join(folder, e.name), e.name.slice(0, -6));
    else if (e.isDirectory()) {
      const walk = (dir) => {
        let list = [];
        try {
          list = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const x of list) {
          if (x.isDirectory()) walk(path.join(dir, x.name));
          else if (x.name.endsWith('.jsonl')) add(path.join(dir, x.name), e.name);
        }
      };
      walk(path.join(folder, e.name, 'subagents'));
    }
  }
  return out;
}

function parse(line, book) {
  if (book.cwd === undefined) {
    const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(line);
    if (m) book.cwd = JSON.parse(`"${m[1]}"`);
  }
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return;
  }
  const { message } = entry;
  const u = message?.usage;
  const at = Date.parse(entry.timestamp);
  if (entry.type !== 'assistant' || !u || !message.id || !at || message.model === '<synthetic>') return;
  // نفس الرد ينكتب سطر لكل جزء منه، وأرقامه تزيد بس
  const old = book.calls.get(message.id);
  const now = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 };
  if (old) for (const f of FIELDS) old[f] = Math.max(old[f], now[f]);
  else book.calls.set(message.id, { at, model: message.model, here: entry.entrypoint === 'sdk-ts', ...now });
}

async function readMore(info, book) {
  const handle = await fs.promises.open(info.file, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(CHUNK, Math.max(1, info.size - book.read)));
    let rest = Buffer.alloc(0);
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, book.read + rest.length);
      if (!bytesRead) break;
      const data = Buffer.concat([rest, buffer.subarray(0, bytesRead)]);
      const end = data.lastIndexOf(NEWLINE);
      if (end !== -1) {
        for (const line of data.toString('utf8', 0, end).split('\n')) parse(line, book);
        book.read += end + 1;
      }
      rest = Buffer.from(data.subarray(end + 1)); // سطر بعده ما كمل: ينقرا المرة الجاية
    }
  } finally {
    await handle.close();
  }
}

// about(pid): { sessionId ← { kind: 'team' | 'check', title, who, role, team } } لجلساتنا المعروفة. titles(pid): عناوين المحادثات
function createLedger({ projects, claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), codexHome, about = () => new Map(), titles = async () => new Map(), foldersOf = () => [], now = Date.now }) {
  const bases = [path.join(claudeHome, 'projects'), codexHome].filter(Boolean); // جلسات Codex نحفظها إحنا بنفس الصيغة
  const files = new Map(); // مسار الملف ← { read, calls, cwd }
  const busy = new Map(); // مشروع ← قراءة شغالة

  async function scan(project, since) {
    const roots = [project.path, ...foldersOf(project.id)]; // والنسخ المعزولة، حتى المحذوفة
    const list = roots.flatMap((root) => bases.flatMap((base) => sessionFolders(base, root))).flatMap(filesIn).filter((f) => f.at >= since);
    list.sort((a, b) => a.born - b.born);
    for (const info of list) {
      let book = files.get(info.file);
      if (!book || info.size < book.read) {
        book = { read: 0, calls: new Map() };
        files.set(info.file, book);
      }
      if (info.size > book.read) await readMore(info, book);
      info.book = book;
    }
    // مجلدين مختلفين ممكن ياخذون نفس الاسم (a-b و a_b)
    const keys = roots.map(folderKey);
    return list.filter(({ book }) => book.cwd === undefined || keys.some((key) => isInside(key, folderKey(book.cwd))));
  }

  async function report(pid, { days = 30 } = {}) {
    const project = projects.get(pid);
    const span = Math.max(1, Math.min(MAX_DAYS, Math.round(Number(days)) || 30));
    const start = new Date(now());
    start.setHours(0, 0, 0, 0);
    const since = new Date(start).setDate(start.getDate() - span + 1);
    while (busy.has(pid)) await busy.get(pid).catch(() => {});
    const work = scan(project, since);
    busy.set(pid, work);
    let list;
    try {
      list = await work;
    } finally {
      busy.delete(pid);
    }

    const known = about(pid);
    const names = await titles(pid).catch(() => new Map());
    const seen = new Set(); // محادثة منسوخة بيها نفس الردود: تنحسب مرة
    const total = zero();
    const byDay = new Map();
    const byModel = new Map();
    const byPlace = new Map();
    const byRole = new Map();
    const bySession = new Map();
    const into = (map, name, u) => addTo(map.get(name) ?? map.set(name, zero()).get(name), u);
    for (const { session, book } of list) {
      const mine = known.get(session);
      for (const [id, call] of book.calls) {
        if (call.at < since || seen.has(id)) continue;
        seen.add(id);
        const place = mine?.kind ?? (call.here ? 'chat' : 'outside');
        addTo(total, call);
        into(byDay, dayOf(call.at), call);
        into(byModel, call.model, call);
        into(byPlace, place, call);
        if (mine?.role) into(byRole, mine.role, call);
        const group = mine?.team ?? session;
        const row = bySession.get(group) ?? bySession.set(group, { id: group, kind: place, title: mine?.title ?? names.get(session) ?? '', at: 0, ...zero() }).get(group);
        row.at = Math.max(row.at, call.at);
        addTo(row, call);
      }
    }
    const sorted = (map, field) => [...map].map(([name, u]) => ({ [field]: name, ...u })).sort((a, b) => spent(b) - spent(a));
    const calendar = Array.from({ length: span }, (_, i) => {
      const day = dayOf(new Date(since).setDate(new Date(since).getDate() + i));
      return { day, ...(byDay.get(day) ?? zero()) };
    });
    return {
      days: calendar,
      total,
      today: byDay.get(dayOf(now())) ?? zero(),
      models: sorted(byModel, 'model'),
      places: sorted(byPlace, 'place'),
      roles: sorted(byRole, 'role'),
      sessions: [...bySession.values()].sort((a, b) => spent(b) - spent(a)).slice(0, 25),
      sessionCount: bySession.size,
    };
  }

  return { report };
}

module.exports = { createLedger, dayOf, folderName };
