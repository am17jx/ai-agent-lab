// اتجاه النص حسب أغلب كلماته. dir="auto" بالمتصفح ياخذ أول حرف بس، فجملة مثل "README صار جاهز" تنقلب،
// والقائمة والجدول يضيع اتجاههم (المتصفح يتجاهل كل عنصر داخله إله dir)
import { DIR } from './lang';

export type Dir = 'rtl' | 'ltr';

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LETTER = /\p{L}/u;
const SAMPLE = 2000; // أول جزء يكفي للقرار، والنص الطويل ما يبطّئ الكتابة

function measure(text: string) {
  let rtl = 0;
  let ltr = 0;
  let first: Dir | undefined;
  for (const word of text.slice(0, SAMPLE).split(/\s+/)) {
    if (RTL.test(word)) {
      rtl++;
      first ??= 'rtl';
    } else if (LETTER.test(word)) {
      ltr++;
      first ??= 'ltr';
    }
  }
  // نص يبدي بعربي يبقى عربي مهما كان بيه إنجليزي. بدون كلمات: اتجاه الواجهة
  const dir: Dir = !first ? DIR : first === 'rtl' || rtl >= ltr ? 'rtl' : 'ltr';
  return { dir, words: rtl + ltr };
}

export const dirOf = (text: string): Dir => measure(text).dir;

// رسالة بيها كود ملصوق: كل سطر باتجاهه. السطر اللي ما بيه كلمات (مثل قوس) يتبع اللي قبله
export function lineDirs(text: string): Dir[] {
  let now = dirOf(text);
  return text.split('\n').map((line) => {
    const { dir, words } = measure(line);
    if (words) now = dir;
    return now;
  });
}

// ---- Markdown ----
// شجرة HTML قبل الرسم (hast)، بس الحقول اللي نحتاجها
interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}
const SENTENCE = 4; // من هذا العدد من الكلمات، الفقرة تاخذ اتجاهها هي. والعنوان القصير يتبع الباقي

// الكود من اليسار دائمًا (إله dir لوحده)، فما ينحسب
const plain = (node: Node): string => {
  if (node.type === 'text') return node.value ?? '';
  if (node.tagName === 'code' || node.tagName === 'pre') return ' ';
  return (node.children ?? []).map(plain).join('');
};
const set = (node: Node, dir: Dir) => { node.properties = { ...node.properties, dir }; };

function setCells(node: Node, table: Dir) {
  for (const child of node.children ?? []) {
    if (child.tagName !== 'td' && child.tagName !== 'th') setCells(child, table);
    else {
      const { dir, words } = measure(plain(child));
      if (dir !== table && words >= SENTENCE) set(child, dir);
    }
  }
}

// الاتجاه يبين على القسم كله (فقرة، قائمة، جدول)، واللي داخله يتبعه
export function rehypeDir() {
  return (tree: Node) => {
    const main = dirOf(plain(tree));
    for (const block of tree.children ?? []) {
      if (block.type !== 'element' || block.tagName === 'pre') continue;
      const { dir, words } = measure(plain(block));
      const chosen = dir !== main && words >= SENTENCE ? dir : main;
      set(block, chosen);
      if (block.tagName === 'table') setCells(block, chosen);
    }
  };
}
