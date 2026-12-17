// يقرا مخرجات المشروع سطر سطر، ويطلع منها الأخطاء الحقيقية: العنوان، والمكان بالكود، والأسطر اللي حولها.
// اللي مو خطأ (تحذيرات، وانقطاع اتصال المتصفح) ينترك، حتى تبقى قائمة المشاكل تنفع
const path = require('path');
const { isInside, toPosix } = require('./paths');

const QUIET_MS = 250; // الخطأ ينكتب بأسطر ورا بعض: إذا سكت هالقد، خلص
const MAX_LINES = 40;

const NOISE = /ExperimentalWarning|DeprecationWarning|AbortError|ECONNRESET|EPIPE|favicon\.ico|ResizeObserver loop|The user aborted|operation was aborted|\[HMR\]/i;
const TIME = /^(?:\[?\d{4}-\d\d-\d\d[T ][\d:.,]+(?:Z|[+-]\d\d:?\d\d)?\]?|\[?\d\d:\d\d:\d\d(?:[.,]\d+)?(?: [AP]M)?\]?)\s*[-|]?\s*/;
// أكثر من برنامج بنفس النافذة: [BFF] من concurrently، أو web-1 | من docker compose
const SOURCE = /^(?:\[([\w:.-]{1,30})\]\s|([\w.-]{1,40})\s+\|\s?)/;

const TYPED = /^(?:(?:✘|×|⨯|✗|X)\s+)?(?:\[?error\]?:?\s+)?(?:uncaught |unhandled |exception in thread "[^"]*" )*(?:exception\. )?(?:\(in promise\) )?([\w.$]*(?:Error|Exception))(?: \[[\w-]+\])?: (.+)/i;
const COMPILER = /^(.+?)(?:\((\d+),\d+\): |:(\d+):\d+ - )error ([A-Z]{2,}\d+): (.+?)(?: \[[^\]]+\])?$/;

// السطر يبدي خطأ؟ { title, file, line, urgent, next }. next: العنوان بالسطر اللي بعده
function headOf(text) {
  let m = COMPILER.exec(text);
  if (m) return { title: `${m[4]}: ${m[5]}`, file: m[1].trim(), line: Number(m[2] ?? m[3]) };
  if (/^Traceback \(most recent call last\):/.test(text)) return { title: '', python: true, urgent: true };
  m = /\[vite\](?: \([^)]*\))? (?:Internal server error|Pre-transform error): (.+)/i.exec(text);
  if (m) return { title: m[1], urgent: true };
  m = /^(?:✘|X|×)\s+\[ERROR\]\s+(.+)/.exec(text);
  if (m) return { title: m[1], urgent: true };
  m = /^\[Nest\].*?\bERROR\b\s+(?:\[[^\]]+\]\s+)?(.+)/.exec(text);
  if (m) return { title: m[1] };
  m = TYPED.exec(text);
  if (m) return { title: `${m[1]}: ${m[2]}`, urgent: /uncaught|unhandled/i.test(text) || /EADDRINUSE|Cannot find module/.test(text) };
  m = /^(panic: .+|fatal error: .+|thread '.*' panicked at .+)/.exec(text);
  if (m) return { title: m[1], urgent: true };
  m = /^ERROR in (.+)/.exec(text) ?? /^(Module not found: .+)/.exec(text);
  if (m) return { title: m[1], urgent: true };
  if (/^fail: [\w.]+\[\d+\]/.test(text)) return { title: '', next: true };
  m = /^(?:error|fatal|critical)(?:\[\w+\])?\s*[:|]\s*(.+)/i.exec(text);
  if (m && !/^\d+$/.test(m[1])) return { title: m[1] };
  return null;
}

const FRAMES = [
  /\(?(?:file:\/\/\/?)?((?:[A-Za-z]:)?[^\s():"']+\.[A-Za-z]{1,5}):(\d+)(?::\d+)?\)?/, // JS و Go و Rust
  /File "([^"]+)", line (\d+)/, // Python
  / in ((?:[A-Za-z]:)?[^:]+):line (\d+)/, // ‎.NET
];

class ErrorWatch {
  // root: مجلد المشروع. cwd: مجلد الأمر. onProblem({ title, details, file, line, urgent, from })
  constructor({ root, cwd = root, onProblem, quietMs = QUIET_MS }) {
    Object.assign(this, { root, cwd, onProblem, quietMs });
    this.blocks = new Map(); // اسم المصدر ← الخطأ اللي بعده ينكتب
  }

  line(raw) {
    const source = SOURCE.exec(raw);
    const from = source ? source[1] ?? source[2] : '';
    // [vite] اسم أداة، مو مصدر: السطر كامل ينفحص أول
    const whole = headOf(raw.replace(TIME, ''));
    const tagged = source && !(whole && /^\[(vite|nest)/i.test(raw));
    const text = tagged ? raw.slice(source[0].length) : raw;
    const key = tagged ? from : '';
    const block = this.blocks.get(key);
    const body = text.replace(TIME, '');
    const head = whole && !tagged ? whole : headOf(body);

    if (block?.python && !head?.python) {
      block.lines.push(text);
      if (/^\S/.test(text)) { // آخر سطر هو الخطأ نفسه
        block.title = text.trim();
        this.close(key);
      } else this.wait(key);
      return;
    }
    if (block?.next && text.trim()) {
      Object.assign(block, { title: text.trim(), next: false });
      block.lines.push(text);
      this.wait(key);
      return;
    }
    if (head) {
      if (block) this.close(key);
      this.blocks.set(key, { ...head, from: key, lines: [text] });
      this.wait(key);
      return;
    }
    if (!block) return;
    if (block.lines.length < MAX_LINES && (!text.trim() || /^\s|^at |^Caused by|^[{}\]|]|^\d+ \|/.test(text))) {
      block.lines.push(text);
      this.wait(key);
    } else this.close(key);
  }

  wait(key) {
    const block = this.blocks.get(key);
    clearTimeout(block.timer);
    block.timer = setTimeout(() => this.close(key), this.quietMs);
    block.timer.unref?.();
  }

  close(key) {
    const block = this.blocks.get(key);
    this.blocks.delete(key);
    clearTimeout(block.timer);
    const details = block.lines.join('\n').trimEnd();
    const title = (block.title || block.lines[0] || '').trim().slice(0, 200);
    if (!title || NOISE.test(title)) return;
    const place = block.file ? this.place(block.file, block.line) : this.find(block);
    this.onProblem({ title, details, file: place?.file ?? '', line: place?.line ?? null, urgent: block.urgent === true, from: block.from });
  }

  end() {
    for (const key of [...this.blocks.keys()]) this.close(key);
  }

  // مسار من المخرجات ← مسار داخل المشروع، أو null إذا برا أو بالمكتبات
  place(file, line) {
    let clean = file.replace(/^file:\/\/\/?/, '').replace(/^webpack-internal:.*?\.\//, '');
    if (process.platform !== 'win32' && file.startsWith('file:///')) clean = `/${clean}`;
    const full = path.resolve(this.cwd, clean);
    if (!isInside(this.root, full) || /[\\/]node_modules[\\/]|[\\/]site-packages[\\/]/.test(full)) return null;
    return { file: toPosix(path.relative(this.root, full)), line: Number(line) || null };
  }

  // أول سطر بالـ stack من كود المشروع نفسه. ببايثون الأقرب للخطأ هو الأخير
  find(block) {
    const lines = block.python ? [...block.lines].reverse() : block.lines;
    for (const text of lines) {
      for (const pattern of FRAMES) {
        const m = pattern.exec(text);
        const place = m && !/^https?$/i.test(m[1].split(':')[0]) && !/^\/\//.test(m[1]) ? this.place(m[1], m[2]) : null;
        if (place) return place;
      }
    }
    return null;
  }
}

module.exports = { ErrorWatch, headOf };
