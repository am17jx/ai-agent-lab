// فرق بين نصين على مستوى الأسطر، بنفس شكل structuredPatch مال الـ SDK:
// { oldStart, oldLines, newStart, newLines, lines: [' ..', '-..', '+..'] }
const MAX_CELLS = 1_500_000; // فوق هذا الحد المقارنة الدقيقة تاخذ وقت، فنعرض القديم كله محذوف والجديد كله مضاف

const toLines = (text) => {
  if (!text) return [];
  const lines = String(text).split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

// أطول تسلسل مشترك، وبعدها نرجع من النهاية نجمع العمليات
function compareMiddle(a, b) {
  if (a.length * b.length > MAX_CELLS) return [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)];
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) out.push(`-${a[i++]}`);
    else out.push(`+${b[j++]}`);
  }
  return out;
}

function diffLines(oldText, newText, context = 3) {
  const a = toLines(oldText);
  const b = toLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;

  const all = [
    ...a.slice(0, start).map((l) => ` ${l}`),
    ...compareMiddle(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    ...a.slice(a.length - end).map((l) => ` ${l}`),
  ];

  // نجمع التغييرات القريبة بقطعة وحدة، وحول كل قطعة كم سطر للسياق
  const hunks = [];
  let hunk = null;
  let oldLine = 1;
  let newLine = 1;
  let lastChange = -Infinity;
  all.forEach((line, i) => {
    if (line[0] !== ' ') {
      if (!hunk || i - lastChange > context * 2 + 1) {
        if (hunk) hunk.end = lastChange + context + 1;
        const from = Math.max(hunk ? hunk.end : 0, i - context);
        hunk = { from, oldStart: oldLine - (i - from), newStart: newLine - (i - from), end: all.length };
        hunks.push(hunk);
      }
      lastChange = i;
    }
    if (line[0] !== '+') oldLine++;
    if (line[0] !== '-') newLine++;
  });
  if (hunk) hunk.end = Math.min(all.length, lastChange + context + 1);
  return hunks.map(({ from, end, oldStart, newStart }) => {
    const lines = all.slice(from, end);
    return {
      oldStart,
      oldLines: lines.filter((l) => l[0] !== '+').length,
      newStart,
      newLines: lines.filter((l) => l[0] !== '-').length,
      lines,
    };
  });
}

function countChanges(hunks) {
  let added = 0;
  let removed = 0;
  for (const h of hunks) {
    for (const line of h.lines) {
      if (line[0] === '+') added++;
      else if (line[0] === '-') removed++;
    }
  }
  return { added, removed };
}

// يقصّ الفرق الطويل للعرض، والعدد الكامل يبقى بـ added و removed
function limitHunks(hunks, max = 400) {
  let left = max;
  const out = [];
  for (const h of hunks) {
    if (left <= 0) return { hunks: out, truncated: true };
    out.push(h.lines.length > left ? { ...h, lines: h.lines.slice(0, left) } : h);
    left -= h.lines.length;
  }
  return { hunks: out, truncated: left < 0 };
}

module.exports = { diffLines, countChanges, limitHunks, toLines };
