// الإكمال وقت الكتابة: «/» بأول الرسالة يفتح الأوامر، و«@» يفتح ملفات المشروع
import type { Command } from './types';

export interface Token {
  kind: 'command' | 'file';
  query: string;
  start: number;
  end: number; // نهاية الكلمة، حتى لو المؤشر بنصها
}

export function tokenAt(text: string, caret: number): Token | null {
  const before = text.slice(0, caret);
  const rest = /^\S*/.exec(text.slice(caret))![0].length;
  const command = /^\/([\w:-]*)$/.exec(before);
  if (command) return { kind: 'command', query: command[1], start: 0, end: caret + rest };
  const file = /(?:^|[\s(«])@([^\s@"]*)$/u.exec(before);
  if (!file) return null;
  return { kind: 'file', query: file[1], start: caret - file[1].length - 1, end: caret + rest };
}

// النص بعد ما ينختار شي من القائمة، ومكان المؤشر الجديد. مسافة وحدة بس بعده
export function complete(text: string, token: Token, value: string) {
  const insert = value.endsWith(' ') ? value : `${value} `;
  const after = text.slice(token.end).replace(/^ /, '');
  return { text: text.slice(0, token.start) + insert + after, caret: token.start + insert.length };
}

// الأمر ما يشتغل إلا بأول الرسالة. المكتوب يبقى بعده، وإذا كان أمر ثاني ينشال
export const withCommand = (text: string, name: string) => `/${name} ${text.replace(/^\s*(?:\/[\p{L}\p{N}:_-]+(?=\s|$))?\s*/u, '')}`;

// أوامر الإضافات اسمها طويل (مثل superpowers:writing-plans)، فالبحث يطابق أي جزء منها.
// الأقرب أول: يبدي بنفس الكلمة، بعدين جزء يبدي بيها، بعدين بنصه، وآخر شي بالشرح
function rank({ name, description }: Command, query: string): number {
  const lower = name.toLowerCase();
  if (lower === query) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.split(/[:\-_]/).some((part) => part.startsWith(query))) return 2;
  if (lower.includes(query)) return 3;
  return query.length > 2 && description.toLowerCase().includes(query) ? 4 : -1;
}

export function findCommands(commands: Command[], query: string, limit = 40): Command[] {
  const q = query.toLowerCase();
  if (!q) return commands.slice(0, limit);
  return commands
    .map((command) => ({ command, score: rank(command, q) }))
    .filter((c) => c.score !== -1)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((c) => c.command);
}
