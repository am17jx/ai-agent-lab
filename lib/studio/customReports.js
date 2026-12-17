// أنواع تقارير يكتبها المستخدم، تبين بكل مشاريعه بجنب الجاهزة. محفوظة بـ .agent-lab/report-types.json.
// النوع المحذوف يبقى بالملف معلّم: تقاريره القديمة تحتاج اسمه، وجلساتها تبقى تتعدل
const crypto = require('crypto');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { STUDIO_HOME, readJson, writeJson } = require('./store');

const LIMITS = { name: 80, note: 200, ask: 8000, section: 120 };
const MAX_SECTIONS = 20;

const line = (value) => value.replace(/\s+/g, ' ').trim();

function check({ name, note = '', ask, sections = [], shell = false } = {}) {
  if (typeof name !== 'string' || !line(name)) throw fail('INVALID_INPUT', tr('اكتب اسم للتقرير', 'Write a name for the report'));
  if (typeof ask !== 'string' || !ask.trim()) throw fail('INVALID_INPUT', tr('اكتب شنو تريد بالتقرير', 'Write what you want in the report'));
  if (typeof note !== 'string' || typeof shell !== 'boolean' || !Array.isArray(sections) || !sections.every((s) => typeof s === 'string')) throw fail('INVALID_INPUT', tr('بيانات نوع التقرير مو صحيحة', "The report type's data isn't valid"));
  const clean = { name: line(name), note: line(note), ask: ask.trim(), sections: sections.map(line).filter(Boolean), shell };
  if (clean.sections.length > MAX_SECTIONS) throw fail('INVALID_INPUT', tr(`الأقسام أكثر من ${MAX_SECTIONS}`, `There are more than ${MAX_SECTIONS} sections`));
  if (clean.name.length > LIMITS.name || clean.note.length > LIMITS.note || clean.ask.length > LIMITS.ask || clean.sections.some((s) => s.length > LIMITS.section)) throw fail('INVALID_INPUT', tr('النص أطول من المسموح', 'The text is longer than allowed'));
  return clean;
}

function createCustomReports({ home = STUDIO_HOME, hub }) {
  const file = path.join(home, 'report-types.json');
  let types;
  const all = () => {
    if (!types) {
      const data = readJson(file, null);
      types = Array.isArray(data?.types) ? data.types : [];
    }
    return types;
  };
  // الملف ينكتب أول: إذا فشل، القائمة تبقى مثل ما هي
  function save(next) {
    writeJson(file, { version: 1, types: next });
    types = next;
    hub.publish('app', { op: 'catalog' });
  }
  function need(id) {
    const type = all().find((t) => t.id === id && !t.removed);
    if (!type) throw fail('REPORT_NOT_FOUND', tr('هذا النوع ما عاد موجود', 'This type no longer exists'));
    return type;
  }

  return {
    all,
    find: (id) => all().find((t) => t.id === id),
    create(input) {
      const type = { id: `custom-${crypto.randomUUID().slice(0, 8)}`, ...check(input) };
      save([...all(), type]);
      return type;
    },
    update(id, input) {
      const type = { ...need(id), ...check(input) };
      save(all().map((t) => (t.id === id ? type : t)));
      return type;
    },
    remove(id) {
      need(id);
      save(all().map((t) => (t.id === id ? { ...t, removed: true } : t)));
    },
  };
}

module.exports = { createCustomReports };
