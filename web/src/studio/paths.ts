// مسارات الملفات بالواجهة: تنعرض دائمًا نسبية لمجلد المشروع، وبـ / مو \
import { languageOf } from './languages';

export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const dirName = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

// مسار كامل على الجهاز، للعرض: ويندوز يرجع حرف القرص أحيانًا صغير
export const showPath = (path: string) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());

// أجزاء مسار كامل، وكل جزء وية المسار اللي يوصله: C:\Users\me ← C:، Users، me
export function crumbs(path: string): { name: string; path: string }[] {
  const windows = /^[A-Za-z]:/.test(path);
  const separator = windows ? '\\' : '/';
  const [first, ...rest] = path.split(/[\\/]/);
  const root = windows ? `${first}\\` : '/';
  const list = [{ name: windows ? first.toUpperCase() : '/', path: root }];
  let at = windows ? first : '';
  for (const name of rest.filter(Boolean)) {
    at += separator + name;
    list.push({ name, path: at });
  }
  return list;
}

// برا المشروع: السيرفر يعرضه كامل (أو بـ ~)، وما ينفتح من هنا
export const isInProject = (path: string) => Boolean(path) && !/^(?:[A-Za-z]:|[\\/~]|\.\.(?:[\\/]|$))/.test(path);

// أوامر الـ Agent تبدي هواي بـ cd لمجلد المشروع نفسه، فيغطي على المهم: بسطر الخطوة ينشال.
// الأمر الكامل يبقى بالتفاصيل وببطاقة الموافقة
const CD = /^(?:cd|Set-Location)\s+(?:"([^"]+)"|'([^']+)'|([^\s;&]+))\s*(?:&&|;)\s*/;
const plainPath = (path: string) => path.replaceAll('\\', '/').replace(/^\/([a-z])\//i, '$1:/').replace(/\/$/, '').toLowerCase();
export function shortCommand(command: string, root: string): string {
  const match = CD.exec(command);
  return match && root && plainPath(match[1] ?? match[2] ?? match[3]) === plainPath(root) ? command.slice(match[0].length) : command;
}

export interface FileRef {
  path: string;
  line?: number;
}

const REF = /^(?<path>[^\s:#`'"<>|*?]+?)(?:(?::(?<line>\d+)(?::\d+|-\d+)?)|(?:#L(?<hash>\d+)(?:-L?\d+)?))?$/u;

// نص بكلام الـ Agent يشير لملف بالمشروع؟ مثل src/app.ts:42 أو المسار الكامل. null: مو ملف
export function fileRef(text: string, root = ''): FileRef | null {
  let value = text.trim().replaceAll('\\', '/');
  const base = root.replaceAll('\\', '/').replace(/\/$/, '');
  // المسار الكامل داخل المشروع يصير نسبي. حروف ويندوز ما تفرق بالحجم
  if (base && value.toLowerCase().startsWith(`${base.toLowerCase()}/`)) value = value.slice(base.length + 1);
  const match = REF.exec(value.replace(/^\.\//, ''));
  if (!match?.groups) return null;
  const { path, line, hash } = match.groups;
  if (!isInProject(path) || path.length > 300 || path.endsWith('/') || /^\w+:\/\//.test(value)) return null;
  const name = baseName(path);
  const known = languageOf(name) !== undefined || /\.(?:txt|lock|csv|log|svg|png|jpe?g|gif|webp|pdf|toml|env)$/i.test(name) || /^\.[\w.-]+$/.test(name);
  if (!known) return null;
  // كلمة وحدة بنقطة ممكن تكون كود (مثل e.target): نقبلها بس إذا اسم ملف واضح
  if (!path.includes('/') && !/^[\w.-]+$/.test(name)) return null;
  const number = Number(line ?? hash);
  return number ? { path, line: number } : { path };
}
