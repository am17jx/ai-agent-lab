// تعديل ملفات الجهاز من المتصفح (File System Access API، بـ Chrome و Edge بس).
// المقبض (handle) يمثل ملف بالجهاز اختاره المستخدم أو سحبه، والمتصفح يسأل قبل أول كتابة عليه.
// السيرفر ما يكتب أي شي: المتصفح يكتب، وبس لما المستخدم يدوس الزر بعد ما يشوف التعديل.
// المقابض بالذاكرة بس (لكل تنفيذ): إذا انعاد تحميل الصفحة تروح، ويبقى التنزيل

// اللي ناقص من أنواع TypeScript، لأن الـ API مو بكل المتصفحات
declare global {
  interface Window {
    showOpenFilePicker?: (options: { multiple: boolean }) => Promise<FileSystemFileHandle[]>;
  }
  interface DataTransferItem {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
  }
}
type WithPermission = { requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState> };

export const canPickHandles = () => typeof window.showOpenFilePicker === 'function';

// نص UTF-8 بالضبط مثل ما بالملف: الترميز الثاني (مثل Windows-1256) يرجع null بدل ما يتحول لعلامات �،
// وعلامة BOM تبقى بالنص. هيچ الكتابة بعدين ما تخرّب الأسطر اللي ما تغيّرت
export function decodeUtf8(bytes: ArrayBuffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

const byRun = new Map<string, (FileSystemFileHandle | undefined)[]>();

// أول ما يبدأ التنفيذ: مقابض الملفات المرفوعة بترتيبها (undefined للملف اللي ما إله مقبض).
// السيرفر يخلي المرفوعة أول وبنفس الترتيب، فمقبض رقم i هو الملف رقم i بمدخل الخطوة، حتى لو السيرفر نظّف اسمه
export function rememberHandles(runId: string, handles: (FileSystemFileHandle | undefined)[]) {
  byRun.set(runId, handles);
}

export const handleAt = (runId: string, index: number) => byRun.get(runId)?.[index];

// يكتب المحتوى الجديد على الملف بالجهاز. قبلها: إذن الكتابة من المتصفح، وإن الملف بعده نفس اللي استلمه الفريق.
// إذا تغيّر من وقتها (أو التعديل انكتب عليه قبل)، ما نكتب فوقه
export async function writeToDevice(handle: FileSystemFileHandle, original: string, content: string) {
  const permission = await (handle as FileSystemFileHandle & WithPermission).requestPermission?.({ mode: 'readwrite' });
  if (permission !== undefined && permission !== 'granted') throw new Error('المتصفح ما سمح بالكتابة على الملف.');
  const now = decodeUtf8(await (await handle.getFile()).arrayBuffer());
  if (now !== original) {
    throw new Error('الملف تغيّر بالجهاز من وقت ما استلمه الفريق (أو التعديل انكتب عليه قبل)، فما كتبنا فوقه. نزّل النسخة الجديدة وقارنها باليد.');
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (err) {
    // بدون abort يبقى الملف المؤقت (.crswap) جنب الملف. الأصل ما يتغيّر إلا بـ close
    await writable.abort().catch(() => {});
    throw err;
  }
}

// بدون مقبض (ملف من GitHub، أو متصفح ما يدعم، أو الصفحة انعاد تحميلها): تنزيل بنفس الاسم
export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.split('/').pop() ?? name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
