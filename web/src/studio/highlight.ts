// تلوين الكود سطر سطر. highlight.js يرجّع HTML كامل للنص كله (والنص بيه مهرّب)، وإحنا نقسمه على الأسطر
// حتى كل سطر ينعرض لوحده برقمه أو بلون الفرق مالته
import hljs from 'highlight.js/lib/common';
import dart from 'highlight.js/lib/languages/dart';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import dos from 'highlight.js/lib/languages/dos';
import powershell from 'highlight.js/lib/languages/powershell';
import properties from 'highlight.js/lib/languages/properties';

hljs.registerLanguage('dart', dart);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('dos', dos);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('properties', properties);

const MAX_CODE = 400_000; // أكبر من هذا التلوين يعلّق الصفحة، فينعرض بدون ألوان

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

// span مفتوح ممكن يمتد على أكثر من سطر (مثل تعليق طويل): نسده بنهاية السطر ونفتحه باللي بعده
export function splitLines(html: string): string[] {
  const open: string[] = [];
  return html.split('\n').map((line) => {
    const start = open.join('');
    for (const [tag] of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      if (tag === '</span>') open.pop();
      else open.push(tag);
    }
    return start + line + '</span>'.repeat(open.length);
  });
}

export function highlightLines(code: string, language: string | undefined): string[] {
  if (!language || code.length > MAX_CODE || !hljs.getLanguage(language)) return escapeHtml(code).split('\n');
  return splitLines(hljs.highlight(code, { language, ignoreIllegals: true }).value);
}

// أسطر فرق (كل سطر يبدي بـ ' ' أو '-' أو '+'). القديم والجديد كل واحد يتلوّن لوحده، لأن خلطهم مو كود صحيح
export function highlightHunk(lines: string[], language: string | undefined): string[] {
  const side = (skip: string) => {
    const own = lines.filter((l) => l[0] !== skip);
    return highlightLines(own.map((l) => l.slice(1)).join('\n'), language);
  };
  const before = side('+');
  const after = side('-');
  let i = 0;
  let j = 0;
  return lines.map((line) => {
    if (line[0] === '-') return before[i++];
    if (line[0] === '+') return after[j++];
    i++;
    return after[j++];
  });
}
