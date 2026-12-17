// حفظ بيانات الاستوديو (قائمة المشاريع، والفرق) كملفات JSON بمجلد .agent-lab/ أو AGENT_LAB_HOME.
// ملف مؤقت بعدين rename، فما ينقرا ملف نصه مكتوب
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STUDIO_HOME = process.env.AGENT_LAB_HOME
  ? path.resolve(process.env.AGENT_LAB_HOME)
  : path.join(__dirname, '..', '..', '.agent-lab');

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// على Windows برنامج الحماية أو الفهرسة ممكن يمسك الملف لحظة ويفشل الـ rename، فنعيد كم مرة قبل ما نستسلم
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      pause(10 * (attempt + 1));
    }
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    renameWithRetry(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

// الملف المو موجود يرجع fallback. والتالف ينحفظ باسم ثاني (حتى ما يضيع) ويرجع fallback بدل ما يوقف التطبيق كله
function readJson(file, fallback) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    fs.copyFileSync(file, `${file}.broken-${Date.now()}`);
    return fallback;
  }
}

module.exports = { STUDIO_HOME, writeJson, readJson };
