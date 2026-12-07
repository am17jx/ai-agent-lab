// الفرق بين نصين، حتى تعديل الملف ينعرض «قبل» و«بعد» قبل ما ينكتب على الجهاز:
// - diffLines: سطر بسطر (نفس، أو انحذف، أو انضاف)
// - sideBySide: صفوف «قبل» مقابل «بعد»، والسطر اللي تغيّر يقابل نسخته الشبيهة بنفس الصف
// - diffWords: داخل السطر اللي تغيّر، الكلمات اللي تغيّرت بس (حتى تتظلل)
// - withContext: السطور البعيدة عن أي تغيير تنطوي
// - splitHidden: الأحرف اللي ما تنشاف، حتى تطلع علامة بالعرض

export type DiffLine = { kind: 'same' | 'del' | 'add'; text: string };
export type Skip = { kind: 'skip'; count: number };
export type Part = { text: string; changed: boolean };
// جهة من الصف: رقم السطر ونصه، و parts بس للسطر اللي تغيّر وإله نسخة شبيهة بالجهة الثانية. null = ما إله سطر بهالجهة
export type Side = { no: number; text: string; parts?: Part[] } | null;
export type SplitRow = { kind: 'same' | 'change'; before: Side; after: Side };

// أطول تسلسل مشترك (LCS) بين قائمتين: lcs[i][j] للقائمة a من i و b من j
function lcsTable(a: string[], b: string[]) {
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  return lcs;
}

// يمشي على الجدول: same أو del أو add بالترتيب. الحذف قبل الإضافة بنفس المكان
function walk(a: string[], b: string[], visit: (kind: DiffLine['kind'], text: string) => void) {
  const lcs = lcsTable(a, b);
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      visit('same', a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) visit('del', a[i++]);
    else visit('add', b[j++]);
  }
  while (i < a.length) visit('del', a[i++]);
  while (j < b.length) visit('add', b[j++]);
}

const MAX_LINE_CELLS = 4_000_000; // سطور القديم × الجديد بالوسط
const MAX_WORD_CELLS = 40_000; // كلمات السطر القديم × الجديد
const MAX_PAIR_CHECKS = 2_500; // سطور انحذفت × انضافت بمجموعة تغيير وحدة

// البداية والنهاية المتشابهة تنشال أول (التعديل غالبًا بمكان واحد)، والـ LCS على الوسط بس.
// وإذا الوسط كبير بوايد، كله حذف وبعده إضافة، حتى ما تعلّق الصفحة
export function diffLines(oldText: string, newText: string): DiffLine[] {
  // \r\n (Windows) مثل \n، حتى نهايات السطور ما تخلي كل سطر يطلع متغيّر
  const a = oldText.split(/\r?\n/);
  const b = newText.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const middle: DiffLine[] = [];
  if (midA.length * midB.length > MAX_LINE_CELLS) {
    middle.push(...midA.map((text) => ({ kind: 'del' as const, text })), ...midB.map((text) => ({ kind: 'add' as const, text })));
  } else {
    walk(midA, midB, (kind, text) => middle.push({ kind, text }));
  }
  const same = (text: string): DiffLine => ({ kind: 'same', text });
  return [...a.slice(0, start).map(same), ...middle, ...a.slice(endA).map(same)];
}

// كلمة (حروف بأي لغة، والتشكيل وياها، وأرقام و _)، أو فراغ، أو رمز واحد
const TOKEN = /[\p{L}\p{M}\p{N}_]+|\s+|[^\p{L}\p{M}\p{N}_\s]/gu;

export function diffWords(oldLine: string, newLine: string): [Part[], Part[]] {
  const a = oldLine.match(TOKEN) ?? [];
  const b = newLine.match(TOKEN) ?? [];
  if (a.length * b.length > MAX_WORD_CELLS) return [[{ text: oldLine, changed: true }], [{ text: newLine, changed: true }]];
  const before: Part[] = [];
  const after: Part[] = [];
  // الأجزاء المتجاورة بنفس الحالة تنجمع: تظليل واحد بدل كلمة كلمة
  const push = (parts: Part[], text: string, changed: boolean) => {
    const last = parts.at(-1);
    if (last && last.changed === changed) last.text += text;
    else parts.push({ text, changed });
  };
  walk(a, b, (kind, text) => {
    if (kind !== 'add') push(before, text, kind === 'del');
    if (kind !== 'del') push(after, text, kind === 'add');
  });
  return [before, after];
}

// سطرين متشابهين (نص النص أو أكثر مشترك، بدون الفراغات): الكلمات اللي تغيّرت. وإلا null،
// لأن تظليل كلمات بين سطرين ما إلهم علاقة ما يفيد
function similarParts(oldLine: string, newLine: string): [Part[], Part[]] | null {
  const parts = diffWords(oldLine, newLine);
  const size = (text: string) => text.replace(/\s/g, '').length;
  const common = parts[0].reduce((n, p) => n + (p.changed ? 0 : size(p.text)), 0);
  const total = size(oldLine) + size(newLine);
  return total === 0 || (2 * common) / total >= 0.5 ? parts : null;
}

// مجموعة تغيير: كل سطر انحذف يقابل أول سطر انضاف يشبهه (بالترتيب).
// اللي ما إلها شبيه تتقابل بالترتيب بدون تظليل كلمات، والزايد بجهة يقابله فراغ
function pairUp(dels: string[], adds: string[]) {
  const pairs: { del?: string; add?: string; parts?: [Part[], Part[]] }[] = [];
  const check = dels.length * adds.length <= MAX_PAIR_CHECKS;
  let pending: string[] = [];
  let next = 0;
  const flush = (until: number) => {
    const added = adds.slice(next, until);
    for (let k = 0; k < Math.max(pending.length, added.length); k++) pairs.push({ del: pending[k], add: added[k] });
    pending = [];
    next = until;
  };
  for (const del of dels) {
    let match = -1;
    let parts: [Part[], Part[]] | null = null;
    for (let j = next; check && !parts && j < adds.length; j++) {
      parts = similarParts(del, adds[j]);
      match = j;
    }
    if (!parts) {
      pending.push(del);
      continue;
    }
    flush(match);
    pairs.push({ del, add: adds[next++], parts });
  }
  flush(adds.length);
  return pairs;
}

// صفوف «قبل» و«بعد»، وأرقام السطور لكل جهة
export function sideBySide(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind === 'same') {
      const { text } = lines[i++];
      rows.push({ kind: 'same', before: { no: ++oldNo, text }, after: { no: ++newNo, text } });
      continue;
    }
    const dels: string[] = [];
    const adds: string[] = [];
    for (; i < lines.length && lines[i].kind !== 'same'; i++) (lines[i].kind === 'del' ? dels : adds).push(lines[i].text);
    for (const { del, add, parts } of pairUp(dels, adds)) {
      rows.push({
        kind: 'change',
        before: del === undefined ? null : { no: ++oldNo, text: del, parts: parts?.[0] },
        after: add === undefined ? null : { no: ++newNo, text: add, parts: parts?.[1] },
      });
    }
  }
  return rows;
}

// للعرض: اللي ما تغيّر (same) ينطوي بعدده، إلا context حول كل تغيير.
// سطر واحد بس ما ينطوي: سطر «⋯ 1 سطر» بنفس طوله، فما يوفّر شي
export function withContext<T extends { kind: string }>(items: T[], context = 3): (T | Skip)[] {
  const shown = items.map(() => false);
  items.forEach((item, i) => {
    if (item.kind === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(items.length - 1, i + context); k++) shown[k] = true;
  });
  shown.forEach((on, i) => {
    if (!on && shown[i - 1] !== false && shown[i + 1] !== false) shown[i] = true;
  });
  const rows: (T | Skip)[] = [];
  items.forEach((item, i) => {
    const last = rows.at(-1);
    if (shown[i]) rows.push(item);
    else if (last?.kind === 'skip') (last as Skip).count++;
    else rows.push({ kind: 'skip', count: 1 });
  });
  return rows;
}

// أحرف ما تنشاف: تنسيق (مثل U+202E اللي يقلب ترتيب السطر، أو مسافة بعرض صفر) وتحكم، إلا التاب ونهاية السطر.
// بالعرض كل وحد يطلع علامة بدل ما ينطبع، حتى التعديل ما يخبّي كود يبين غير ما هو (Trojan Source)
const HIDDEN = /(?![\t\n\r])[\p{Cf}\p{Cc}]/gu;
export type Piece = { text: string; hidden: boolean };

export function splitHidden(text: string): Piece[] {
  const pieces: Piece[] = [];
  let last = 0;
  for (const match of text.matchAll(HIDDEN)) {
    if (match.index > last) pieces.push({ text: text.slice(last, match.index), hidden: false });
    pieces.push({ text: match[0], hidden: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), hidden: false });
  return pieces;
}

export const countHidden = (text: string) => [...text.matchAll(HIDDEN)].length;

// U+202E
export const codePoint = (char: string) => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
