// ملاحظات ومهام المشروع: شي يريد المستخدم يضيفه أو يسويه بعدين، مكتوب بمكان واحد.
// كل مشروع ملف JSON بمجلد .agent-lab/notes/
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { STUDIO_HOME, readJson, writeJson } = require('./store');
const { cut, str } = require('./toolView');

const KINDS = ['note', 'task'];
const MAX_NOTES = 1000;
const MAX_TEXT = 8000;
const SAVE_DELAY = 300;

function cleanText(text) {
  const clean = cut(str(text).trim(), MAX_TEXT);
  if (!clean) throw fail('INVALID_INPUT', tr('اكتب شي بالملاحظة', 'Write something in the note'));
  return clean;
}

function createNotes({ home = STUDIO_HOME, hub, now = Date.now, log = () => {} } = {}) {
  const fileOf = (pid) => path.join(home, 'notes', `${pid}.json`);
  const books = new Map(); // رقم المشروع ← { seq, notes }
  const dirty = new Set();
  let timer;

  function book(pid) {
    if (!books.has(pid)) {
      const data = readJson(fileOf(pid), null);
      const notes = Array.isArray(data?.notes) ? data.notes : [];
      books.set(pid, { seq: data?.seq ?? notes.reduce((max, n) => Math.max(max, n.id), 0), notes });
    }
    return books.get(pid);
  }

  function saveNow() {
    clearTimeout(timer);
    timer = undefined;
    for (const pid of dirty) {
      dirty.delete(pid);
      try {
        writeJson(fileOf(pid), { version: 1, ...book(pid) });
      } catch (err) {
        log(`Notes of project ${pid} were not saved: ${err.message}`);
      }
    }
  }

  function changed(pid) {
    dirty.add(pid);
    timer ??= setTimeout(saveNow, SAVE_DELAY);
    hub.publish('app', { op: 'notes', projectId: pid });
  }

  function get(pid, id) {
    const note = book(pid).notes.find((n) => n.id === Number(id));
    if (!note) throw fail('NOTE_NOT_FOUND', tr('الملاحظة مو موجودة', "The note doesn't exist"));
    return note;
  }

  return {
    get,
    list: (pid) => [...book(pid).notes],

    // tasks: المهام اللي بعدها ما خلصت
    counts(pid) {
      const notes = book(pid).notes;
      return { tasks: notes.filter((n) => n.kind === 'task' && !n.done).length, notes: notes.filter((n) => n.kind === 'note').length };
    },

    add(pid, { kind = 'note', text } = {}) {
      if (!KINDS.includes(kind)) throw fail('INVALID_INPUT', tr('النوع لازم يكون note أو task', 'The kind must be note or task'));
      const data = book(pid);
      if (data.notes.length >= MAX_NOTES) throw fail('INVALID_INPUT', tr(`وصلت ${MAX_NOTES} ملاحظة. احذف القديمة أول`, `You've reached ${MAX_NOTES} notes. Delete old ones first`));
      const at = now();
      const note = { id: ++data.seq, kind, text: cleanText(text), done: false, createdAt: at, updatedAt: at, doneAt: null };
      data.notes.push(note);
      changed(pid);
      return note;
    },

    update(pid, id, { text, done } = {}) {
      const note = get(pid, id);
      if (done !== undefined && typeof done !== 'boolean') throw fail('INVALID_INPUT', tr('done لازم تكون true أو false', 'done must be true or false'));
      if (text !== undefined) note.text = cleanText(text);
      if (done !== undefined && done !== note.done) {
        note.done = done;
        note.doneAt = done ? now() : null;
      }
      note.updatedAt = now();
      changed(pid);
      return note;
    },

    remove(pid, id) {
      const data = book(pid);
      data.notes.splice(data.notes.indexOf(get(pid, id)), 1);
      changed(pid);
    },

    close: saveNow,
  };
}

module.exports = { createNotes, KINDS };
